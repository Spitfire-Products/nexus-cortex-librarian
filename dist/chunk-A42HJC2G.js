import {
  locForLine,
  locForRange
} from "./chunk-RRHMZRWC.js";
import {
  LEGACY_SETUP_EXTENSIONS,
  MAX_FILE_BYTES,
  READER_VERSION,
  cleanMetadataBlock,
  comparable,
  mergeMetadataBlocks,
  resolveMetadata,
  scanDirectory
} from "./chunk-GWO4SI2K.js";
import {
  DEFAULT_MODEL_FILE,
  LocalEmbedError,
  LocalEngine,
  RUNTIME_PACKAGE,
  RUNTIME_TELEMETRY_FIX,
  RerankEngines,
  disableRuntimeTelemetry,
  l2normalize,
  locateRuntime,
  modelFacts,
  modelProblem,
  runtimeInstallLine,
  runtimeTelemetryLine,
  runtimeTelemetryRefusal,
  serve
} from "./chunk-DX5GXZY6.js";
import {
  cleanExtractSettings,
  formatSwitchedOff,
  isExtractExt,
  resolveExtractConfig
} from "./chunk-5BM2ABLE.js";

// src/errors.ts
var LibrarianError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.name = "LibrarianError";
    this.code = code;
  }
  /** `JSON.stringify(error)` gives `{ code, message }`. */
  toJSON() {
    return { code: this.code, message: this.message };
  }
};

// src/allow.ts
function normalizeAllowList(input) {
  if (input === void 0) return void 0;
  if (!Array.isArray(input)) throw new LibrarianError("invalid_argument", "allowedCorpora must be an array of library ids (an empty array allows no library).");
  const out = [];
  for (const x of input) {
    if (typeof x !== "string") throw new LibrarianError("invalid_argument", "allowedCorpora must contain only library ids (strings).");
    if (!out.includes(x)) out.push(x);
  }
  return Object.freeze(out);
}
function restrictConfig(cfg, allowed) {
  const list = normalizeAllowList(allowed);
  if (list === void 0) return cfg;
  const effective = cfg.allowedCorpora ? list.filter((id) => cfg.allowedCorpora.includes(id)) : list;
  const keep = new Set(effective);
  return { ...cfg, corpora: cfg.corpora.filter((c) => keep.has(c.id)), allowedCorpora: Object.freeze([...effective]) };
}
var shown = (id) => {
  const t = id.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
  return t.length > 80 ? t.slice(0, 80) + "\u2026" : t;
};
function unknownCorpusError(id, cfg) {
  const known = cfg.corpora.map((c) => c.id);
  return new LibrarianError("unknown_corpus", `No library "${shown(id)}". Known: ${known.length ? known.map(shown).join(", ") : "(none)"}.`);
}

// src/pdfCopyConfig.ts
import os from "node:os";
import path from "node:path";
var PDF_COPY_WORD_EXTENSIONS = [".docx", ".docm", ".dotx", ".dotm"];
var PDF_COPY_DEFAULT_TIMEOUT_SEC = 180;
var PDF_COPY_FORMAT_VERSION = 1;
var PDF_COPY_MAP_VERSION = 5;
var isObj = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
function pathFromFile(p, file, env) {
  if (p === "~" || p.startsWith("~/")) return path.join(env.CORTEX_HOME || env.HOME || os.homedir(), p.slice(1));
  if (!/[\\/]/.test(p)) return p;
  return file ? path.resolve(path.dirname(file), p) : path.resolve(p);
}
function cleanPdfCopyBlock(raw, ctx = {}) {
  if (raw === void 0 || raw === null) return void 0;
  if (raw === false) return false;
  if (raw === true) return {};
  if (!isObj(raw)) return { _problems: ['"pdfCopy" must be an object (or true / false); the defaults are used'] };
  const env = ctx.env ?? process.env;
  const problems = Array.isArray(raw["_problems"]) ? raw["_problems"].filter((x) => typeof x === "string") : [];
  const out = {};
  const known = /* @__PURE__ */ new Set(["converter", "soffice", "timeoutSec", "extensions", "pages", "fontconfig", "_problems"]);
  for (const k of Object.keys(raw)) if (!known.has(k)) problems.push(`unknown key "${k.slice(0, 40)}" in the pdfCopy block (ignored)`);
  if (raw["converter"] !== void 0) {
    if (raw["converter"] === "libreoffice") out.converter = "libreoffice";
    else problems.push('"converter" must be "libreoffice" (the only converter; it is used)');
  }
  if (raw["soffice"] !== void 0) {
    if (typeof raw["soffice"] === "string" && raw["soffice"].trim()) out.soffice = pathFromFile(raw["soffice"].trim(), ctx.file, env);
    else problems.push('"soffice" must be a non-empty path or command name (ignored)');
  }
  if (raw["fontconfig"] !== void 0) {
    if (typeof raw["fontconfig"] === "string" && raw["fontconfig"].trim()) {
      const t = raw["fontconfig"].trim();
      out.fontconfig = t === "~" || t.startsWith("~/") ? pathFromFile(t, ctx.file, env) : ctx.file ? path.resolve(path.dirname(ctx.file), t) : path.resolve(t);
    } else problems.push('"fontconfig" must be the path of a fonts.conf file (ignored)');
  }
  if (raw["timeoutSec"] !== void 0) {
    const t = raw["timeoutSec"];
    if (typeof t === "number" && Number.isFinite(t) && t >= 1 && t <= 3600) out.timeoutSec = Math.floor(t);
    else problems.push(`"timeoutSec" must be a number from 1 to 3600 (${PDF_COPY_DEFAULT_TIMEOUT_SEC} is used)`);
  }
  if (raw["extensions"] !== void 0) {
    const l = raw["extensions"];
    if (!Array.isArray(l) || l.some((x) => typeof x !== "string")) problems.push('"extensions" must be a list of file types such as ".docx" (the defaults are used)');
    else {
      const lower = l.map((x) => x.trim().toLowerCase().replace(/^(?=[^.])/, "."));
      const ok = [...new Set(lower.filter((x) => PDF_COPY_WORD_EXTENSIONS.includes(x)))];
      for (const x of lower) if (!ok.includes(x)) problems.push(`"extensions": ${x.slice(0, 20)} is not a Word file type (use ${PDF_COPY_WORD_EXTENSIONS.join(" ")})`);
      if (ok.length) out.extensions = ok;
    }
  }
  if (raw["pages"] !== void 0) {
    if (raw["pages"] === "prefer" || raw["pages"] === "fallback") out.pages = raw["pages"];
    else problems.push('"pages" must be "prefer" or "fallback" (prefer is used)');
  }
  if (problems.length) out._problems = problems;
  return out;
}
function mergePdfCopyBlocks(base, over) {
  const b = base === false ? void 0 : base;
  if (over === false) return void 0;
  const o = over;
  if (!b && !o) return void 0;
  const problems = [...b?._problems ?? [], ...o?._problems ?? []];
  return { ...b, ...o, ...problems.length ? { _problems: [...new Set(problems)] } : {} };
}
function resolvePdfCopy(cfg, corpus) {
  const own = cleanPdfCopyBlock(corpus.pdfCopy);
  const top = cleanPdfCopyBlock(cfg.pdfCopy);
  if (own === false) return null;
  if (own === void 0 && (top === void 0 || top === false || corpus.builtin === true)) return null;
  const m = mergePdfCopyBlocks(top, own) ?? {};
  return { converter: "libreoffice", ...m.soffice ? { soffice: m.soffice } : {}, ...m.fontconfig ? { fontconfig: m.fontconfig } : {}, timeoutSec: m.timeoutSec ?? PDF_COPY_DEFAULT_TIMEOUT_SEC, extensions: m.extensions ?? [...PDF_COPY_WORD_EXTENSIONS], pages: m.pages ?? "prefer", problems: [...m._problems ?? []] };
}

// src/graphRegex.ts
import vm from "node:vm";
var MAX_PATTERN_CHARS = 400;
var ALLOWED_FLAGS = "imsu";
var PATTERN_BUDGET_MS = 40;
var PATTERN_STRIKES = 3;
var MAX_SCAN_CHARS = 2e4;
var MAX_MATCHES_PER_PASSAGE = 200;
function braceQuantifier(src, i) {
  const m = /^\{(\d{1,5})(?:(,)(\d{0,5}))?\}/.exec(src.slice(i, i + 16));
  if (!m) return null;
  const max = m[2] === void 0 ? Number(m[1]) : m[3] === "" ? Infinity : Number(m[3]);
  return { max, end: i + m[0].length };
}
function staticProblem(source, flags = "") {
  if (typeof source !== "string" || !source) return "the pattern is empty";
  if (source.length > MAX_PATTERN_CHARS) return `the pattern is longer than ${MAX_PATTERN_CHARS} characters`;
  if (typeof flags !== "string" || [...flags].some((f) => !ALLOWED_FLAGS.includes(f)) || new Set(flags).size !== flags.length) return `flags may only be some of ${[...ALLOWED_FLAGS].join(", ")} (once each)`;
  const stack = [{ varQuant: false, alt: false }];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      const n3 = source[i + 1];
      if (n3 === void 0) return "the pattern ends with a backslash";
      if (/[1-9]/.test(n3) || n3 === "k" && source[i + 2] === "<") return "back-references are not allowed (they can take exponential time)";
      if ((n3 === "p" || n3 === "P" || n3 === "u" || n3 === "x") && source[i + 2] === "{") {
        const close = source.indexOf("}", i + 3);
        i = close < 0 ? source.length : close + 1;
        continue;
      }
      i += 2;
      continue;
    }
    if (ch === "[") {
      i++;
      while (i < source.length && source[i] !== "]") i += source[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (ch === "(") {
      stack.push({ varQuant: false, alt: false });
      i++;
      if (source[i] === "?") {
        const t = source.slice(i, i + 4);
        i += t.startsWith("?<=") || t.startsWith("?<!") ? 3 : t.startsWith("?<") && !t.startsWith("?<=") && !t.startsWith("?<!") ? source.indexOf(">", i) - i + 1 : 2;
      }
      continue;
    }
    if (ch === ")") {
      if (stack.length < 2) return "unbalanced parentheses";
      const f = stack.pop();
      i++;
      let max = 1;
      const q = source[i];
      if (q === "*" || q === "+") max = Infinity;
      else if (q === "?") max = 1;
      else if (q === "{") {
        const b = braceQuantifier(source, i);
        if (b) max = b.max;
      }
      if (max > 1 && (f.varQuant || f.alt)) return "a repeated group holds a repeat or an alternative (nested repeats can take exponential time): rewrite it without nesting";
      const parent = stack[stack.length - 1];
      parent.varQuant ||= f.varQuant || max > 1;
      parent.alt ||= f.alt;
      continue;
    }
    if (ch === "|") {
      stack[stack.length - 1].alt = true;
      i++;
      continue;
    }
    if (ch === "*" || ch === "+") {
      stack[stack.length - 1].varQuant = true;
      i++;
      continue;
    }
    if (ch === "{") {
      const b = braceQuantifier(source, i);
      if (b) {
        if (b.max > 1) stack[stack.length - 1].varQuant = true;
        i = b.end;
        continue;
      }
    }
    i++;
  }
  if (stack.length !== 1) return "unbalanced parentheses";
  let rx;
  try {
    rx = new RegExp(source, flags + "g");
  } catch (e) {
    return `not a valid regular expression (${String(e.message).replace(/^Invalid regular expression: /, "").slice(0, 120)})`;
  }
  if (new RegExp(rx.source, rx.flags.replace("g", "")).test("")) return "the pattern matches the empty text";
  return null;
}
function directRunner(source, flags = "") {
  const rx = new RegExp(source, flags.includes("g") ? flags : flags + "g");
  return { run: (text2) => collect(rx, text2.length > MAX_SCAN_CHARS ? text2.slice(0, MAX_SCAN_CHARS) : text2), strikes: () => 0, off: () => false };
}
function collect(rx, text2) {
  const out = [];
  rx.lastIndex = 0;
  let m;
  while ((m = rx.exec(text2)) !== null) {
    out.push({ index: m.index, text: m[0], ...m[1] !== void 0 ? { group: m[1] } : {} });
    if (out.length >= MAX_MATCHES_PER_PASSAGE) break;
    if (m[0] === "") rx.lastIndex++;
  }
  return out;
}
var SCRIPT = new vm.Script(`(function () {
  const rx = new RegExp(__src, __flags); const out = []; let m;
  while ((m = rx.exec(__text)) !== null) { out.push([m.index, m[0], m[1] === undefined ? null : m[1]]); if (out.length >= __max) break; if (m[0] === '') rx.lastIndex++; }
  return out;
})()`, { filename: "librarian-graph-pattern.js" });
function guardedRunner(source, flags, budgetMs = PATTERN_BUDGET_MS) {
  const ctx = vm.createContext(/* @__PURE__ */ Object.create(null), { name: "librarian-graph", codeGeneration: { strings: false, wasm: false } });
  const c = ctx;
  c["__src"] = source;
  c["__flags"] = flags.includes("g") ? flags : flags + "g";
  c["__max"] = MAX_MATCHES_PER_PASSAGE;
  let strikes = 0;
  return {
    run: (text2) => {
      if (strikes >= PATTERN_STRIKES) return "timeout";
      c["__text"] = text2.length > MAX_SCAN_CHARS ? text2.slice(0, MAX_SCAN_CHARS) : text2;
      try {
        const rows = SCRIPT.runInContext(ctx, { timeout: budgetMs, breakOnSigint: false });
        return rows.map((r) => ({ index: r[0], text: r[1], ...r[2] !== null ? { group: r[2] } : {} }));
      } catch (e) {
        if (e.code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
          strikes++;
          return "timeout";
        }
        return [];
      } finally {
        c["__text"] = "";
      }
    },
    strikes: () => strikes,
    off: () => strikes >= PATTERN_STRIKES
  };
}

// src/graphTypes.ts
var GRAPH_VERSION = 1;
var GRAPH_RULES_VERSION = 3;
var GRAPH_FILE = "graph.json";
var GRAPH_DOCS_FILE = "graph.docs.json";

// src/graphConfig.ts
import crypto from "node:crypto";
var DEFAULT_MAX_ENTITIES = 5e3;
var DEFAULT_MAX_MENTIONS = 100;
var DEFAULT_MAX_RELATIONS = 2e4;
var MAX_PATTERNS = 40;
var KIND_RE = /^[a-z][a-z0-9_-]{0,30}$/;
var RESERVED_KINDS = /* @__PURE__ */ new Set(["topic"]);
var STD_PREFIXES = "ISO|IEC|ASTM|ASME|ANSI|DIN|EN|BS|IEEE|NFPA|SAE|API|AWS|OSHA|UL";
var DEFAULT_PATTERNS = [
  { kind: "standard", regex: `\\b(?:${STD_PREFIXES})(?:/[A-Z]{2,5})?[ \\u00a0-][A-Z]?\\d{1,6}[A-Z]?(?:[-.]\\d{1,4})?(?:[-.]\\d{1,4})?(?::\\d{4})?(?![\\w-])` },
  { kind: "part", regex: "\\b(?:P/N|PN|P\\.N\\.|Part(?:[ \\u00a0]+(?:No\\.?|Number|#))?)[ \\u00a0]*[:#]?[ \\u00a0]*([A-Z0-9][A-Z0-9-]{3,24}[A-Z0-9])(?![\\w-])" },
  { kind: "document", regex: `\\b(?!(?:${STD_PREFIXES}|HTTP|UTF|COVID|RFC|ISBN)-)[A-Z]{2,5}-\\d{2,6}(?:-\\d{1,3})?(?![\\w-])` },
  { kind: "document", weak: true, regex: `(?<![\\w-])(?!(?:${STD_PREFIXES}|HTTP|UTF|COVID|RFC|ISBN)[ \\u00a0])[A-Z]{2,5}[ \\u00a0]\\d{2,6}(?:-\\d{1,3})?(?![\\w-])` }
];
var GRAPH_KEYS = ["mode", "patterns", "kinds", "maxEntities", "maxMentions", "maxRelations", "defaultPatterns", "topics", "mergeCopies"];
var prim = (v) => typeof v === "string" || typeof v === "number" || typeof v === "boolean";
function cleanGraphBlock(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const o = raw;
  const out = {};
  for (const k of GRAPH_KEYS) {
    const v = o[k];
    if (v === void 0) continue;
    if (k === "patterns") {
      if (Array.isArray(v)) out[k] = v.slice(0, MAX_PATTERNS + 10).map((e) => e && typeof e === "object" && !Array.isArray(e) ? Object.fromEntries(Object.entries(e).filter(([, x]) => prim(x))) : e === null || prim(e) ? e : null);
      else out[k] = null;
    } else if (k === "kinds") {
      if (Array.isArray(v)) out[k] = v.slice(0, 100).map((e) => prim(e) ? e : null);
      else out[k] = null;
    } else if (prim(v)) out[k] = v;
  }
  return out;
}
function mergeGraphBlocks(base, over) {
  return base || over ? { ...base, ...over } : void 0;
}
function graphKilled(env = process.env) {
  return ["1", "true", "yes", "on"].includes(String(env["LIBRARIAN_NO_GRAPH"] ?? "").trim().toLowerCase());
}
var isInt = (v, lo, hi) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
function graphBlockOf(cfg, c) {
  if (c.graph === false) return void 0;
  return mergeGraphBlocks(cfg.graph, typeof c.graph === "object" ? c.graph : void 0);
}
var hasGraphBlock = (cfg, corpora = cfg.corpora) => corpora.some((c) => graphBlockOf(cfg, c) !== void 0);
function resolveGraph(cfg, c, env = process.env) {
  const b = graphBlockOf(cfg, c);
  if (!b) return { kind: "none" };
  if (graphKilled(env)) return { kind: "off", reason: "switched off with LIBRARIAN_NO_GRAPH=1", killed: true };
  const bad2 = (reason) => ({ kind: "invalid", reason });
  if (b.mode !== void 0 && b.mode !== "rules") return bad2('mode must be "rules" (the only mode this version has: the graph is made by rules, with no model)');
  if (b.maxEntities !== void 0 && !isInt(b.maxEntities, 10, 1e5)) return bad2("maxEntities must be a whole number between 10 and 100000");
  if (b.maxMentions !== void 0 && !isInt(b.maxMentions, 1, 1e3)) return bad2("maxMentions must be a whole number between 1 and 1000");
  if (b.maxRelations !== void 0 && !isInt(b.maxRelations, 10, 2e5)) return bad2("maxRelations must be a whole number between 10 and 200000");
  if (b.defaultPatterns !== void 0 && typeof b.defaultPatterns !== "boolean") return bad2("defaultPatterns must be true or false");
  if (b.topics !== void 0 && typeof b.topics !== "boolean") return bad2("topics must be true or false");
  if (b.mergeCopies !== void 0 && typeof b.mergeCopies !== "boolean") return bad2("mergeCopies must be true or false");
  if (b.patterns !== void 0 && !Array.isArray(b.patterns)) return bad2('patterns must be a list of { "kind", "regex" } entries');
  if (b.kinds !== void 0 && (!Array.isArray(b.kinds) || b.kinds.some((k) => typeof k !== "string" || !KIND_RE.test(k)))) return bad2("kinds must be a list of kind names (lower case letters, digits, - and _)");
  if ((b.patterns?.length ?? 0) > MAX_PATTERNS) return bad2(`patterns may hold at most ${MAX_PATTERNS} entries`);
  const defaults = b.defaultPatterns !== false;
  const problems = [];
  const specs = [];
  (b.patterns ?? []).forEach((p, i) => {
    const at = `pattern ${i + 1}`;
    if (!p || typeof p !== "object") {
      problems.push(`${at}: must be an object with a "kind" and a "regex"`);
      return;
    }
    if (typeof p.kind !== "string" || !KIND_RE.test(p.kind)) {
      problems.push(`${at}: kind must be a name of lower case letters, digits, - and _ (at most 31 characters)`);
      return;
    }
    if (RESERVED_KINDS.has(p.kind)) {
      problems.push(`${at}: the kind "${p.kind}" is made by the rules from headings; pick another name`);
      return;
    }
    if (typeof p.regex !== "string") {
      problems.push(`${at}: regex must be a text`);
      return;
    }
    const flags = p.flags === void 0 ? "" : p.flags;
    if (typeof flags !== "string") {
      problems.push(`${at}: flags must be a text`);
      return;
    }
    const why = staticProblem(p.regex, flags);
    if (why) {
      problems.push(`${at} (${p.kind}): ${why}`);
      return;
    }
    specs.push({ kind: p.kind, source: p.regex, flags, builtin: false });
  });
  const patterns = [...specs, ...defaults ? DEFAULT_PATTERNS.map((d) => ({ kind: d.kind, source: d.regex, flags: "", builtin: true, ...d.weak ? { weak: true } : {} })) : []];
  const kinds = b.kinds ? [...new Set(b.kinds)].sort() : void 0;
  const maxEntities = b.maxEntities ?? DEFAULT_MAX_ENTITIES;
  const maxMentions = b.maxMentions ?? DEFAULT_MAX_MENTIONS;
  const maxRelations = b.maxRelations ?? DEFAULT_MAX_RELATIONS;
  const topics = b.topics !== false;
  const mergeCopies = b.mergeCopies !== false;
  const key = crypto.createHash("sha1").update(JSON.stringify({ r: GRAPH_RULES_VERSION, p: patterns.map((x) => [x.kind, x.source, x.flags]), kinds: kinds ?? null, maxEntities, maxMentions, maxRelations, topics, mergeCopies })).digest("hex");
  return { kind: "on", s: { mode: "rules", patterns, ...kinds ? { kinds } : {}, maxEntities, maxMentions, maxRelations, topics, mergeCopies, defaults, custom: specs.length, problems, key } };
}

// src/pageReadConfig.ts
import { createHash } from "node:crypto";
var VISION_DEFAULTS = { maxPages: 40, maxPagesPerRun: 200, timeoutSec: 90, dpi: 150, concurrency: 1, maxPixels: 4e3, imageFirst: true };
var PAGE_READ_FORMAT_VERSION = 2;
var DEFAULT_VISION_PROMPT = "Transcribe this page exactly as written, in reading order, as plain text. Do not summarise, translate, correct or add anything. Mark a word you cannot read with [?]. If the page has no writing on it, reply with nothing.";
var isObj2 = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
var ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
var KNOWN = ["enabled", "endpoint", "model", "apiKeyEnv", "private", "sensitive", "maxPages", "maxPagesPerRun", "timeoutSec", "dpi", "maxPixels", "imageFirst", "prompt", "concurrency", "_problems"];
var isInt2 = (v, lo, hi) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
function cleanVisionBlock(raw) {
  if (raw === void 0 || raw === null) return void 0;
  if (raw === false) return false;
  if (!isObj2(raw)) return { _problems: ['"vision" must be an object (or false): { "enabled": true, "endpoint": "http://127.0.0.1:8080/v1", "model": "..." }'] };
  const problems = Array.isArray(raw["_problems"]) ? raw["_problems"].filter((x) => typeof x === "string") : [];
  const out = {};
  const known = new Set(KNOWN);
  for (const k of Object.keys(raw)) if (!known.has(k)) problems.push(`unknown key "${k.slice(0, 40)}" in the vision block`);
  const bool = (k) => {
    const v = raw[k];
    if (v === void 0) return;
    if (typeof v === "boolean") out[k] = v;
    else problems.push(`"${k}" must be true or false`);
  };
  bool("enabled");
  bool("private");
  bool("sensitive");
  bool("imageFirst");
  const str = (k, max) => {
    const v = raw[k];
    if (v === void 0) return;
    if (typeof v === "string" && v.trim() && v.length <= max) out[k] = v.trim();
    else problems.push(`"${k}" must be a non-empty text of at most ${max} characters`);
  };
  str("endpoint", 500);
  str("model", 200);
  if (raw["apiKeyEnv"] !== void 0) {
    const v = raw["apiKeyEnv"];
    if (typeof v === "string" && ENV_NAME.test(v)) out.apiKeyEnv = v;
    else problems.push('"apiKeyEnv" must be the NAME of an environment variable (the key itself must never be written in a configuration file)');
  }
  const int = (k, lo, hi) => {
    const v = raw[k];
    if (v === void 0) return;
    if (isInt2(v, lo, hi)) out[k] = v;
    else problems.push(`"${k}" must be a whole number from ${lo} to ${hi}`);
  };
  int("maxPages", 1, 1e4);
  int("maxPagesPerRun", 1, 1e5);
  int("dpi", 72, 600);
  int("maxPixels", 500, 2e4);
  int("concurrency", 1, 8);
  if (raw["timeoutSec"] !== void 0) {
    const v = raw["timeoutSec"];
    if (typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= 3600) out.timeoutSec = v;
    else problems.push('"timeoutSec" must be a number from 1 to 3600');
  }
  if (raw["prompt"] !== void 0) {
    const v = raw["prompt"];
    if (typeof v === "string" && v.trim() && v.length <= 4e3) out.prompt = v;
    else problems.push('"prompt" must be a non-empty text of at most 4000 characters');
  }
  if (problems.length) out._problems = [...new Set(problems)];
  return out;
}
function mergeVisionBlocks(base, over) {
  const b = base === false ? void 0 : base;
  if (over === false) return void 0;
  const o = over;
  if (!b && !o) return void 0;
  const problems = [...b?._problems ?? [], ...o?._problems ?? []];
  const { _problems: _b, ...bb } = b ?? {};
  const { _problems: _o, ...oo } = o ?? {};
  void _b;
  void _o;
  return { ...bb, ...oo, ...problems.length ? { _problems: [...new Set(problems)] } : {} };
}
function isPrivateHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h) return false;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h === "::1") return true;
  const v4 = (a, b) => a === 127 || a === 10 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const o = m.slice(1).map(Number);
    return o.every((x) => x <= 255) && v4(o[0], o[1]);
  }
  const dotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  if (dotted) return isPrivateHost(dotted[1]);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    const lo = parseInt(mapped[2], 16);
    return v4(hi >> 8, hi & 255) && lo >= 0;
  }
  return /^f[cd][0-9a-f]{2}:/.test(h);
}
var sha16 = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
function resolveVision(cfg, corpus) {
  if (corpus.builtin === true) return { kind: "none" };
  const own = cleanVisionBlock(corpus.vision);
  const top = cleanVisionBlock(cfg.vision);
  if (own === false) return { kind: "off", reason: 'switched off for this library ("vision": false)' };
  if (own === void 0 && (top === void 0 || top === false)) return { kind: "none" };
  const m = mergeVisionBlocks(top, own) ?? {};
  if (m._problems?.length) return { kind: "invalid", reason: m._problems.join("; "), problems: [...m._problems] };
  const enabled = m.enabled === true;
  const missing = [];
  if (enabled && !m.endpoint) missing.push('"endpoint" is required (for example http://127.0.0.1:8080/v1)');
  if (enabled && !m.model) missing.push('"model" is required');
  if (missing.length) return { kind: "invalid", reason: missing.join("; "), problems: missing };
  let url;
  if (m.endpoint) {
    try {
      url = new URL(m.endpoint);
    } catch {
      const p = ['"endpoint" is not a valid URL'];
      return { kind: "invalid", reason: p[0], problems: p };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      const p = ['"endpoint" must start with http:// or https://'];
      return { kind: "invalid", reason: p[0], problems: p };
    }
    if (url.username || url.password) {
      const p = ['"endpoint" must not contain a user name or password (put the key in an environment variable and name it in apiKeyEnv)'];
      return { kind: "invalid", reason: p[0], problems: p };
    }
  }
  if (!url) return { kind: "off", reason: "vision.enabled is not true", ...m.model ? { model: m.model } : {} };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const priv = isPrivateHost(host);
  const sensitive = corpus.sensitive === true || m.sensitive === true;
  const requirePrivate = m.private !== false;
  const refuse = (reason) => ({ kind: "refused", reason, host, private: priv, ...m.model ? { model: m.model } : {} });
  if (sensitive && !priv) return refuse(`this library is sensitive: page images may only go to a server on this machine or a private network, and ${host} is not one (no setting lifts this)`);
  if (requirePrivate && !priv) return refuse(`"private" is true (the default), so page images may only go to a server on this machine or a private network, and ${host} is not one; use a local or private-network server, or set "private": false for a library that is not sensitive`);
  if (!priv && url.protocol !== "https:") return refuse(`${host} is a public host and the endpoint is http: a public host needs https`);
  if (!enabled) return { kind: "off", reason: "vision.enabled is not true", host, private: priv, ...m.model ? { model: m.model } : {} };
  const base = url.href.replace(/[?#].*$/, "").replace(/\/+$/, "");
  const chat = /\/chat\/completions$/.test(base);
  const root = chat ? base.replace(/\/chat\/completions$/, "") : base;
  const prompt = m.prompt ?? DEFAULT_VISION_PROMPT;
  return { kind: "on", s: {
    chatUrl: chat ? base : `${base}/chat/completions`,
    modelsUrl: `${root}/models`,
    host,
    private: priv,
    requirePrivate,
    sensitive,
    model: m.model,
    ...m.apiKeyEnv ? { apiKeyEnv: m.apiKeyEnv } : {},
    maxPages: m.maxPages ?? VISION_DEFAULTS.maxPages,
    maxPagesPerRun: m.maxPagesPerRun ?? VISION_DEFAULTS.maxPagesPerRun,
    timeoutSec: m.timeoutSec ?? VISION_DEFAULTS.timeoutSec,
    dpi: m.dpi ?? VISION_DEFAULTS.dpi,
    maxPixels: m.maxPixels ?? VISION_DEFAULTS.maxPixels,
    imageFirst: m.imageFirst ?? VISION_DEFAULTS.imageFirst,
    concurrency: m.concurrency ?? VISION_DEFAULTS.concurrency,
    prompt,
    promptIsDefault: m.prompt === void 0,
    promptHash: sha16(prompt)
  } };
}
var pageKeyOf = (s) => sha16(`${s.model}\0${s.promptHash}\0${s.dpi}\0${s.maxPixels}\0${s.imageFirst ? 1 : 0}\0${PAGE_READ_FORMAT_VERSION}`);

// src/config.ts
import crypto2 from "node:crypto";
import fs from "node:fs";
import os2 from "node:os";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
var DEFAULT_EXTENSIONS = [".md", ".mdx", ".txt", ".rst", ".html", ".htm"];
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
var EMBEDDING_KEYS = ["provider", "baseUrl", "model", "apiKeyEnv", "dimensions", "queryPrefix", "documentPrefix", "batch", "timeoutMs", "quantize", "semanticMin", "modelDir", "modelFile", "runtimeDir", "threads", "maxTokens", "pooling", "precision", "depth", "wordsFloor", "rateLimitWaitMs"];
function cleanEmbeddingBlock(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const out = {};
  for (const k of EMBEDDING_KEYS) {
    const v = raw[k];
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}
var RERANK_KEYS = ["provider", "baseUrl", "model", "apiKeyEnv", "topN", "blend", "maxChars", "timeoutMs", "private", "modelDir", "modelFile", "runtimeDir", "threads", "maxTokens", "accountId", "accountIdEnv", "blendBy", "keepFused", "documentSlots"];
function cleanRerankBlock(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const out = {};
  for (const k of RERANK_KEYS) {
    const v = raw[k];
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || k === "documentSlots" && v !== void 0) out[k] = v;
  }
  return out;
}
function configFiles(env = process.env, cwd = process.cwd()) {
  const home = env.CORTEX_HOME || env.HOME || os2.homedir();
  const files = [path2.join(home, ".cortex", "corpora.json"), path2.join(cwd, ".cortex", "corpora.json")];
  if (env.LIBRARIAN_CONFIG) files.push(env.LIBRARIAN_CONFIG);
  const real = (f) => {
    try {
      return fs.realpathSync(f);
    } catch {
      return path2.resolve(f);
    }
  };
  return files.filter((f, i) => !files.slice(i + 1).some((g) => real(g) === real(f)));
}
var BUILTIN_CORPUS_ID = "cortex-docs";
var PACKAGE_NAME = "@nexus-cortex/librarian";
function packageDir(fromUrl = import.meta.url) {
  let dir = path2.dirname(fileURLToPath(fromUrl));
  for (let i = 0; i < 6; i++) {
    try {
      if (JSON.parse(fs.readFileSync(path2.join(dir, "package.json"), "utf8")).name === PACKAGE_NAME) return dir;
    } catch {
    }
    const up = path2.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}
function builtinCorpusDir(pkgDir = packageDir()) {
  if (!pkgDir) return null;
  const dir = path2.join(pkgDir, "corpus", BUILTIN_CORPUS_ID);
  try {
    return fs.statSync(path2.join(dir, "MANIFEST.json")).isFile() ? dir : null;
  } catch {
    return null;
  }
}
function builtinCorpus(dir) {
  let key = "";
  try {
    key = crypto2.createHash("sha256").update(fs.readFileSync(path2.join(dir, "MANIFEST.json"))).digest("hex");
  } catch {
  }
  return { id: BUILTIN_CORPUS_ID, title: "nexus-cortex documentation", paths: [dir], extensions: [".md"], builtin: true, ...key ? { indexKey: key } : {} };
}
function pathFromFile2(p, file, env) {
  if (p === "~" || p.startsWith("~/")) return path2.join(env.CORTEX_HOME || env.HOME || os2.homedir(), p.slice(1));
  return path2.resolve(path2.dirname(file), p);
}
function cleanModelDir(block, file, env) {
  const d = block.modelDir;
  return typeof d === "string" && d.trim() && !path2.isAbsolute(d) ? { ...block, modelDir: pathFromFile2(d.trim(), file, env) } : block;
}
function cleanSemantic(sc, file, env) {
  if (!sc || typeof sc !== "object" || Array.isArray(sc)) return sc;
  const o = sc;
  if (!("sgrepPath" in o) && !("sgrepFrom" in o)) return sc;
  const { sgrepPath, sgrepFrom: _f, ...rest } = o;
  void _f;
  return typeof sgrepPath === "string" && sgrepPath.trim() ? { ...rest, sgrepPath: pathFromFile2(sgrepPath.trim(), file, env), sgrepFrom: "config" } : rest;
}
function sgrepHintOf(c) {
  const sc = c.semantic;
  if (typeof sc !== "object" || sc === null || typeof sc.sgrepPath !== "string" || !sc.sgrepPath) return void 0;
  return { path: sc.sgrepPath, from: sc.sgrepFrom === "option" ? "option" : "config" };
}
function applySgrepPath(cfg, explicit) {
  const top = explicit ?? cfg.semantic?.sgrepPath;
  const topFrom = explicit ? "option" : cfg.semantic?.sgrepFrom === "option" ? "option" : "config";
  if (!top && !cfg.corpora.some((c) => sgrepHintOf(c))) return cfg;
  const corpora = cfg.corpora.map((c) => {
    if (c.semantic === false) return c;
    const own = typeof c.semantic === "object" && c.semantic ? c.semantic : {};
    const ownHint = sgrepHintOf(c);
    const path19 = explicit ?? ownHint?.path ?? top;
    if (!path19) return c;
    const from = explicit ? "option" : ownHint ? ownHint.from : topFrom;
    return { ...c, semantic: { ...own, sgrepPath: path19, sgrepFrom: from } };
  });
  return { ...cfg, corpora, ...top ? { semantic: { ...cfg.semantic, sgrepPath: top, sgrepFrom: topFrom } } : {} };
}
function mergeFiles(files, env) {
  const byId = /* @__PURE__ */ new Map();
  let answer2;
  let embedding;
  let rerank;
  let graph;
  let semantic;
  let metadata;
  let pdfCopy;
  let vision;
  let storeDir;
  let builtin;
  let wordDepth;
  let fusedDepth;
  for (const f of files) {
    const c = readJson(f);
    if (!c) continue;
    for (const corpus of c.corpora ?? []) {
      if (!corpus || typeof corpus.id !== "string" || !Array.isArray(corpus.paths)) continue;
      const prose = typeof corpus.root === "string" && corpus.root ? { ...corpus.stem === void 0 ? { stem: true } : {}, ...corpus.minMass === void 0 ? { minMass: 0.35 } : {} } : {};
      const extract = cleanExtractSettings(corpus.extract);
      const { extract: _x, sensitive: _s, embedding: _e, metadata: _m, pdfCopy: _p, vision: _v, graph: _g, ...rest } = corpus;
      void _x;
      void _s;
      void _e;
      void _m;
      void _p;
      void _v;
      void _g;
      const corpusMeta = cleanMetadataBlock(corpus.metadata);
      const corpusPdf = cleanPdfCopyBlock(corpus.pdfCopy, { file: f, env });
      const corpusVision = cleanVisionBlock(corpus.vision);
      const corpusGraph = corpus.graph === false ? false : cleanGraphBlock(corpus.graph);
      const corpusEmbedding = corpus.embedding === false ? false : cleanEmbeddingBlock(corpus.embedding);
      const corpusEmbeddingAt = corpusEmbedding ? cleanModelDir(corpusEmbedding, f, env) : corpusEmbedding;
      const sem = cleanSemantic(corpus.semantic, f, env);
      byId.set(corpus.id, { ...prose, ...rest, ...sem !== corpus.semantic ? { semantic: sem } : {}, ...extract ? { extract } : {}, ...corpusEmbeddingAt !== void 0 ? { embedding: corpusEmbeddingAt } : {}, ...corpusMeta !== void 0 ? { metadata: corpusMeta } : {}, ...corpusPdf !== void 0 ? { pdfCopy: corpusPdf } : {}, ...corpusVision !== void 0 ? { vision: corpusVision } : {}, ...corpusGraph !== void 0 ? { graph: corpusGraph } : {}, ...corpus.sensitive === true ? { sensitive: true } : {}, paths: corpus.paths.map((p) => path2.resolve(path2.dirname(f), p)), ...typeof corpus.root === "string" && corpus.root ? { root: path2.resolve(path2.dirname(f), corpus.root) } : {} });
    }
    if (c.answer) answer2 = { ...answer2, ...c.answer };
    {
      const e = cleanEmbeddingBlock(c.embedding);
      if (e) embedding = { ...embedding, ...cleanModelDir(e, f, env) };
    }
    {
      const r = cleanRerankBlock(c.rerank);
      if (r) rerank = { ...rerank, ...cleanModelDir(r, f, env) };
    }
    {
      const g = cleanGraphBlock(c.graph);
      if (g) graph = mergeGraphBlocks(graph, g);
    }
    {
      const sc = cleanSemantic(c.semantic, f, env);
      if (sc && typeof sc === "object" && !Array.isArray(sc)) semantic = { ...semantic, ...sc };
    }
    {
      const m = cleanMetadataBlock(c.metadata);
      if (m && typeof m === "object") metadata = mergeMetadataBlocks(metadata, m);
    }
    {
      const pc = cleanPdfCopyBlock(c.pdfCopy, { file: f, env });
      if (pc && typeof pc === "object") pdfCopy = mergePdfCopyBlocks(pdfCopy, pc);
    }
    {
      const v = cleanVisionBlock(c.vision);
      if (v && typeof v === "object") vision = mergeVisionBlocks(vision, v);
    }
    if (c.storeDir) storeDir = c.storeDir;
    if (typeof c.builtin === "boolean") builtin = c.builtin;
    if (c.wordDepth !== void 0) wordDepth = c.wordDepth;
    if (c.fusedDepth !== void 0) fusedDepth = c.fusedDepth;
  }
  return { corpora: byId, ...answer2 ? { answer: answer2 } : {}, ...embedding ? { embedding } : {}, ...rerank ? { rerank } : {}, ...graph ? { graph } : {}, ...semantic ? { semantic } : {}, ...metadata ? { metadata } : {}, ...pdfCopy ? { pdfCopy } : {}, ...vision ? { vision } : {}, ...storeDir ? { storeDir } : {}, ...builtin !== void 0 ? { builtin } : {}, ...wordDepth !== void 0 ? { wordDepth } : {}, ...fusedDepth !== void 0 ? { fusedDepth } : {} };
}
var assemble = (m, corpora) => ({ corpora, ...m.answer ? { answer: m.answer } : {}, ...m.embedding ? { embedding: m.embedding } : {}, ...m.rerank ? { rerank: m.rerank } : {}, ...m.graph ? { graph: m.graph } : {}, ...m.semantic ? { semantic: m.semantic } : {}, ...m.metadata ? { metadata: m.metadata } : {}, ...m.pdfCopy ? { pdfCopy: m.pdfCopy } : {}, ...m.vision ? { vision: m.vision } : {}, ...m.storeDir ? { storeDir: m.storeDir } : {}, ...m.builtin !== void 0 ? { builtin: m.builtin } : {}, ...m.wordDepth !== void 0 ? { wordDepth: m.wordDepth } : {}, ...m.fusedDepth !== void 0 ? { fusedDepth: m.fusedDepth } : {} });
function loadConfig(env = process.env, cwd = process.cwd(), builtinDir = void 0, allowedCorpora = void 0) {
  const m = mergeFiles(configFiles(env, cwd), env);
  const dir = m.builtin === false ? null : builtinDir === void 0 ? builtinCorpusDir() : builtinDir;
  const corpora = [...m.corpora.values()];
  if (dir && !m.corpora.has(BUILTIN_CORPUS_ID)) corpora.push(builtinCorpus(dir));
  return restrictConfig(applySgrepPath(assemble(m, corpora)), allowedCorpora);
}
function loadConfigFile(file, env = process.env, allowedCorpora = void 0) {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new LibrarianError("failed", `Cannot read the configuration file ${file} (${e.code === "ENOENT" ? "not found" : e instanceof SyntaxError ? "not valid JSON" : e.code ?? "unreadable"}).`);
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new LibrarianError("failed", `Cannot read the configuration file ${file} (not a JSON object).`);
  const m = mergeFiles([file], env);
  return restrictConfig(applySgrepPath(assemble(m, [...m.corpora.values()])), allowedCorpora);
}
function mergeConfigs(base, over) {
  const byId = new Map(base.corpora.map((c) => [c.id, c]));
  for (const c of over.corpora) byId.set(c.id, c);
  const answer2 = base.answer || over.answer ? { ...base.answer, ...over.answer } : void 0;
  const embedding = base.embedding || over.embedding ? { ...base.embedding, ...over.embedding } : void 0;
  const semantic = base.semantic || over.semantic ? { ...base.semantic, ...over.semantic } : void 0;
  const rerank = base.rerank || over.rerank ? { ...base.rerank, ...over.rerank } : void 0;
  const graph = mergeGraphBlocks(base.graph, over.graph);
  const metadata = mergeMetadataBlocks(base.metadata, over.metadata);
  const pdfCopy = mergePdfCopyBlocks(base.pdfCopy, over.pdfCopy);
  const vision = mergeVisionBlocks(base.vision, over.vision);
  const storeDir = over.storeDir ?? base.storeDir;
  const builtin = over.builtin ?? base.builtin;
  const wordDepth = over.wordDepth ?? base.wordDepth;
  const fusedDepth = over.fusedDepth ?? base.fusedDepth;
  return { corpora: [...byId.values()], ...answer2 ? { answer: answer2 } : {}, ...embedding ? { embedding } : {}, ...rerank ? { rerank } : {}, ...graph ? { graph } : {}, ...semantic ? { semantic } : {}, ...metadata ? { metadata } : {}, ...pdfCopy ? { pdfCopy } : {}, ...vision ? { vision } : {}, ...storeDir ? { storeDir } : {}, ...builtin !== void 0 ? { builtin } : {}, ...wordDepth !== void 0 ? { wordDepth } : {}, ...fusedDepth !== void 0 ? { fusedDepth } : {} };
}
var DEFAULT_WORD_DEPTH = 12;
var MAX_POOL_DEPTH = 200;
function withPool(cfg, corpus) {
  const w = corpus.wordDepth === void 0 ? cfg.wordDepth : void 0;
  const f = corpus.fusedDepth === void 0 ? cfg.fusedDepth : void 0;
  return w === void 0 && f === void 0 ? corpus : { ...corpus, ...w !== void 0 ? { wordDepth: w } : {}, ...f !== void 0 ? { fusedDepth: f } : {} };
}
function poolSettings(c) {
  const out = { problems: [] };
  for (const key of ["wordDepth", "fusedDepth"]) {
    const v = c[key];
    if (v === void 0) continue;
    if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_POOL_DEPTH) out[key] = v;
    else out.problems.push(`"${key}" must be a whole number from 1 to ${MAX_POOL_DEPTH}`);
  }
  return out;
}
function storeRoot(cfg, env = process.env) {
  return cfg.storeDir ?? path2.join(env.CORTEX_HOME || env.HOME || os2.homedir(), ".cortex", "librarian");
}

// src/mdHygiene.ts
var MD_HYGIENE_VERSION = 3;
var isMarkdownExt = (ext) => ext === ".md" || ext === ".mdx" || ext === ".markdown";
var FRONT_MATTER_MAX_LINES = 100;
var RULE_LINE = /^---[ \t]*$/;
var CLOSE_LINE = /^(?:---|\.\.\.)[ \t]*$/;
var PLAIN_KEY = "[\\p{L}_][\\p{L}\\p{N}_ .\\-()/'\u2019]{0,63}";
var KEY_LINE = new RegExp(`^(?:${PLAIN_KEY}(?::${PLAIN_KEY})*|(?:"(?:[^"\\\\]|\\\\.){1,64}"|'(?:[^']|''){1,64}')[ \\t]*):(?:[ \\t]|$)`, "u");
var COMMENT_LINE = /^#/;
var MORE_LINE = /^(?:[ \t]*$|[ \t]+\S|-(?:[ \t]|$))/;
var LEFT_LIST_ITEM = /^-(?:[ \t]|$)/;
var OPENS_A_VALUE = /^(?:$|[#&!])/;
var READER_WORDS = ["Note", "Warning", "Caution", "Danger", "Important", "Attention", "Notice", "Tip", "Hint", "Remember", "NB"];
var TO_THE_READER = new RegExp(`^(?:${[...new Set(READER_WORDS.flatMap((x) => [x, x.toUpperCase()]))].join("|")})(?: \\d{1,3})?[ \\t]*:`);
function frontMatterLines(lines) {
  if (!RULE_LINE.test((lines[0] ?? "").replace(/^\uFEFF/, ""))) return 0;
  const end = Math.min(lines.length, FRONT_MATTER_MAX_LINES);
  let i = 1;
  while (i < end && COMMENT_LINE.test(lines[i])) i++;
  if (i >= end || !KEY_LINE.test(lines[i]) || TO_THE_READER.test(lines[i])) return 0;
  let listMayFollow = false;
  for (; i < end; i++) {
    const l = lines[i];
    if (CLOSE_LINE.test(l)) return i + 1;
    const key = KEY_LINE.exec(l);
    if (key) {
      listMayFollow = OPENS_A_VALUE.test(l.slice(key[0].length).trim());
      continue;
    }
    if (!MORE_LINE.test(l) && !COMMENT_LINE.test(l)) return 0;
    if (LEFT_LIST_ITEM.test(l) && !listMayFollow) return 0;
  }
  return 0;
}
var FENCE_OPEN = /^[ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]*)*(`{3,}(?=[^`]*$)|~{3,})/;
var INDENTED = /^(?: {4}| {0,3}\t)/;
var LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
var PARAGRAPH_END = /\n(?=[ \t]*(?:\n|$)|[ \t]*(?:`{3}|~{3})|#{1,6}[ \t])/g;
var BLANK = /^[ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]+)*$/;
var ANCHOR = /<a(?=\s)[^<>]*?(?:\/>|>[ \t]*\n?[ \t]*<\/a[ \t]*>)/iy;
function noiseRanges(text2) {
  const out = [];
  const special = /\\[^\n]|`+|<!--|<a(?=\s)|\n/gi;
  let lineStart = 0;
  let blankUpTo = 0;
  let atLineStart = true;
  let previousBlank = true;
  let inCode = false;
  let inList = false;
  let noCommentEnd = false;
  const unpaired = /* @__PURE__ */ new Map();
  let ends = -1;
  const paragraphEnd = (from) => {
    if (from > ends) {
      PARAGRAPH_END.lastIndex = from;
      const m = PARAGRAPH_END.exec(text2);
      ends = m ? m.index : text2.length;
    }
    return ends;
  };
  let pos = 0;
  while (pos < text2.length) {
    if (atLineStart) {
      atLineStart = false;
      lineStart = pos;
      blankUpTo = pos;
      let eol = text2.indexOf("\n", pos);
      if (eol < 0) eol = text2.length;
      const line = text2.slice(pos, eol);
      const blank = line.trim() === "";
      const indented = INDENTED.test(line);
      inCode = !blank && indented && !inList && (previousBlank || inCode);
      previousBlank = blank;
      if (!blank && !indented) inList = LIST_ITEM.test(line);
      const fence = inCode ? null : FENCE_OPEN.exec(line);
      if (fence) {
        const close = new RegExp(`\\n[ \\t]*(?:>[ \\t]*)*${fence[1][0]}{${fence[1].length},}[ \\t]*(?=\\n|$)`, "g");
        close.lastIndex = eol;
        const m2 = close.exec(text2);
        pos = m2 ? m2.index + m2[0].length + 1 : text2.length;
        atLineStart = true;
        previousBlank = false;
        continue;
      }
      if (inCode || blank) {
        pos = eol + 1;
        atLineStart = true;
        continue;
      }
    }
    special.lastIndex = pos;
    const m = special.exec(text2);
    if (!m) break;
    const at = m.index;
    const tok = m[0];
    pos = at + tok.length;
    if (tok === "\n") {
      atLineStart = true;
      continue;
    }
    if (tok[0] === "\\") continue;
    if (tok[0] === "`") {
      const n3 = tok.length;
      if (pos < (unpaired.get(n3) ?? 0)) continue;
      const end = paragraphEnd(pos);
      const run = new RegExp(`(?<!\`)\`{${n3}}(?!\`)`, "g");
      run.lastIndex = pos;
      const c = run.exec(text2.slice(0, end));
      if (!c) {
        unpaired.set(n3, end);
        continue;
      }
      const nl2 = text2.slice(pos, c.index).lastIndexOf("\n");
      if (nl2 >= 0) {
        lineStart = pos + nl2 + 1;
        blankUpTo = lineStart;
      }
      pos = c.index + n3;
      blankUpTo = Math.min(blankUpTo, lineStart);
      continue;
    }
    let stop = -1;
    if (tok === "<!--") {
      if (noCommentEnd) continue;
      const close = text2.indexOf("-->", at + 2);
      if (close < 0) {
        noCommentEnd = true;
        continue;
      }
      if (!BLANK.test(text2.slice(blankUpTo, at)) && close >= paragraphEnd(at)) continue;
      stop = close + 3;
    } else {
      ANCHOR.lastIndex = at;
      const a = ANCHOR.exec(text2);
      if (!a || !/\s(?:id|name)\s*=/i.test(a[0]) || /\shref\s*=/i.test(a[0])) continue;
      stop = at + a[0].length;
    }
    out.push([at, stop]);
    const startsLine = BLANK.test(text2.slice(blankUpTo, at));
    const nl = text2.slice(at, stop).lastIndexOf("\n");
    if (nl >= 0) {
      lineStart = at + nl + 1;
      blankUpTo = startsLine ? stop : lineStart;
    } else if (startsLine) blankUpTo = stop;
    pos = stop;
  }
  return out;
}
function markdownLines(lines) {
  const front = frontMatterLines(lines);
  const body = front ? lines.slice(front) : lines.slice();
  const head = new Array(front).fill(null);
  const text2 = body.join("\n");
  if (!/<!--|<a\s/i.test(text2)) return [...head, ...body];
  const ranges = noiseRanges(text2);
  const out = head;
  let from = 0;
  let r = 0;
  for (const line of body) {
    const to = from + line.length;
    while (r < ranges.length && ranges[r][1] <= from) r++;
    const pieces = [];
    let cursor = from;
    let touched = false;
    for (let i = r; i < ranges.length; i++) {
      const [a, b] = ranges[i];
      if (a > to || a === to && b > a) break;
      touched = true;
      if (a > cursor) addPiece(pieces, text2.slice(cursor, a));
      cursor = Math.max(cursor, Math.min(b, to));
    }
    if (!touched) out.push(line);
    else {
      if (cursor < to) addPiece(pieces, text2.slice(cursor, to));
      const kept = pieces.join("");
      if (!kept.trim()) out.push(null);
      else out.push((/^\s/.test(line) ? kept : kept.trimStart()).trimEnd());
    }
    from = to + 1;
  }
  return out;
}
function addPiece(pieces, next) {
  const last = pieces[pieces.length - 1];
  const piece = last !== void 0 && (last.endsWith(" ") || last.endsWith("	")) ? next.replace(/^[ \t]+/, "") : next;
  if (piece) pieces.push(piece);
}
var LEFTOVER = /<!--|-->|<a\s/i;
var COMMENT_THEN_KEY = /^#[^\n]*\n[^\s:#-][^\n]*:(?:[ \t]|\n|$)/;
var SHOWN_KEY = /^[^\s:][^\n]*:(?:[ \t]|$)/m;
var SHOWN_CLOSE = /^(?:---|\.\.\.)[ \t]*$/gm;
function showsClosedBlock(text2) {
  const k = SHOWN_KEY.exec(text2);
  if (!k) return false;
  SHOWN_CLOSE.lastIndex = k.index + k[0].length;
  return SHOWN_CLOSE.test(text2);
}
var mayHideTopBlock = (chunks) => chunks.length === 0 || chunks[0].start > 3;
var opensWithRuleLine = (firstChars) => RULE_LINE.test(firstChars.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "");
var showsMarkdownNoise = (chunks) => chunks.some((c) => c.start === 1 && c.text.startsWith("---") || c.start <= FRONT_MATTER_MAX_LINES && (showsClosedBlock(c.text) || COMMENT_THEN_KEY.test(c.text)) || LEFTOVER.test(c.text) || LEFTOVER.test(c.heading));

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
  const written = src.split(/\r?\n/);
  const out = [];
  const trail = [];
  const lines = opts.hygiene === true && opts.src === void 0 && isMarkdownExt(ext) ? markdownLines(written) : written;
  let buf = [];
  let start = 1;
  let heading = "";
  const flush = (endLine) => {
    const sec = buf;
    const base = start;
    buf = [];
    start = endLine + 1;
    const text2 = sec.filter((l) => l !== null).join("\n").trim();
    if (text2.length < 20 && !(written.slice(base - 1, endLine).join("\n").trim().length >= 20 && sec.some((l) => !!l?.trim() && !MD_HEADING.test(l)))) return;
    const paras = [];
    let run = [];
    const close = () => {
      if (!run.length) return;
      let s;
      let e;
      for (const i of run) if (sec[i].trim()) {
        if (s === void 0) s = base + i;
        e = base + i;
      }
      paras.push({ text: run.map((i) => sec[i]).join("\n"), ...s !== void 0 ? { s, e } : {} });
      run = [];
    };
    sec.forEach((l, i) => {
      if (l === null) return;
      if (l === "") close();
      else run.push(i);
    });
    close();
    if (!paras.length) return;
    paras[0].text = paras[0].text.replace(/^\s+/, "");
    paras[paras.length - 1].text = paras[paras.length - 1].text.replace(/\s+$/, "");
    let cur = [];
    let len = 0;
    const push = () => {
      const t = cur.map((p) => p.text).join("\n\n").trim();
      const first = cur.find((p) => p.s !== void 0);
      const last = [...cur].reverse().find((p) => p.e !== void 0);
      if (t && first && last) out.push({ id: "", file, heading, start: first.s, end: last.e, text: t });
    };
    for (const p of paras) {
      if (cur.length && len + p.text.length + 2 > maxChars) {
        push();
        cur = [];
        len = 0;
      }
      len = cur.length ? len + 2 + p.text.length : p.text.length;
      cur.push(p);
    }
    push();
  };
  lines.forEach((line, i) => {
    const m = line === null ? null : (ext === ".adoc" ? ADOC_HEADING : MD_HEADING).exec(line);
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
  if (opts.src === void 0) return out.map((c, n3) => ({ ...c, id: file + "#" + n3 }));
  const locs = locForLine(src);
  const srcFile = opts.src;
  const stamped = [];
  for (const c of out) {
    const text2 = c.text.split("\n").filter((l2) => !MARKER_LINE.test(l2)).join("\n").trim();
    if (text2.length < 20) continue;
    const l = locForRange(locs, c.start, c.end);
    const loc = { ...l.page !== void 0 ? { page: l.page } : {}, ...l.pageEnd !== void 0 ? { pageEnd: l.pageEnd } : {}, ...l.headingPath?.length ? { headingPath: l.headingPath } : {}, ...l.sheet !== void 0 ? { sheet: l.sheet } : {}, ...l.range ? { range: l.range } : {}, ...l.ocr ? { ocr: true } : {}, src: srcFile };
    stamped.push({ ...c, text: text2, loc });
  }
  return stamped.map((c, n3) => ({ ...c, id: file + "#" + n3 }));
}

// src/bm25.ts
var STOP = /* @__PURE__ */ new Set(["is", "of", "to", "in", "on", "at", "be", "it", "as", "by", "or", "an", "do", "if", "we", "my", "me", "so", "no", "the", "and", "for", "are", "but", "not", "you", "all", "can", "was", "with", "this", "that", "from", "have", "what", "how", "does", "into", "its", "our", "out", "who", "where", "which", "when", "there", "their", "than", "then", "them", "been", "will", "would", "should", "could"]);
var MASS_MIN_N = 3;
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
  /** `minMass` (0.12.0): the coverage floor of THIS call, default the one the index was built with; the second word pass of a search with a neural leg (retrieve.ts) lowers it. `allow` (metadata filter): only the passages it accepts are scored; the statistics of the whole library still weigh the words, so scores stay comparable with an unfiltered search. */
  search(query, k = 10, allow, minMass = this.minMass) {
    const q = [...new Set(tokenize(query, this.stem))];
    const N = this.chunks.length;
    const out = [];
    if (!N || !q.length) return out;
    const Nm = Math.max(N, MASS_MIN_N);
    const idfOf = (t) => Math.log(1 + (Nm - (this.df.get(t) ?? 0) + 0.5) / ((this.df.get(t) ?? 0) + 0.5));
    const idfAll = q.reduce((a, t) => a + idfOf(t), 0);
    for (let i = 0; i < N; i++) {
      if (allow && !allow(this.chunks[i])) continue;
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
      if (s > 0 && (q.length < 2 || matched >= (q.length < 3 ? 1 : 2) && idfHit / idfAll >= minMass)) out.push({ chunk: this.chunks[i], score: s, cover: idfAll > 0 ? Math.round(idfHit / idfAll * 1e3) / 1e3 : 1 });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, k);
  }
};

// src/store.ts
import { randomBytes } from "node:crypto";
import fs2 from "node:fs";
import path3 from "node:path";
var LOC_RULE_VERSION = 2;
var CHUNK_RULE_VERSION = 2;
var INDEX_VERSION = 2;
var SKIP_DIRS = /* @__PURE__ */ new Set(["node_modules", ".git", ".hg", ".svn", "dist", ".cache"]);
var realOrSelf = (p) => {
  try {
    return fs2.realpathSync(p);
  } catch {
    return path3.resolve(p);
  }
};
var within = (outer, inner) => inner === outer || inner.startsWith(outer.endsWith(path3.sep) ? outer : outer + path3.sep);
function listFilesDetailed(corpus) {
  if (corpus.root) return { files: scanDirectory(corpus.root, { extensions: corpus.extensions ?? LEGACY_SETUP_EXTENSIONS, exclude: corpus.exclude ?? [], enforceCaps: false, ...corpus.extract ? { extract: corpus.extract } : {} }).files, skippedLinks: [] };
  const exts = new Set((corpus.extensions ?? DEFAULT_EXTENSIONS).map((e) => e.toLowerCase()));
  const excl = (corpus.exclude ?? []).map((e) => e.toLowerCase());
  const out = [];
  const skippedLinks = [];
  const roots = corpus.paths.map(realOrSelf);
  const walk = (p, base, ancestors) => {
    let st;
    try {
      st = fs2.lstatSync(p);
    } catch {
      return;
    }
    let real;
    if (st.isSymbolicLink()) {
      real = realOrSelf(p);
      if (!roots.some((r) => within(r, real))) {
        skippedLinks.push(path3.relative(base, p).split(path3.sep).join("/") || path3.basename(p));
        return;
      }
      try {
        st = fs2.statSync(p);
      } catch {
        return;
      }
    }
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(path3.basename(p))) return;
      const here = real ?? realOrSelf(p);
      if (ancestors.includes(here)) return;
      let names = [];
      try {
        names = fs2.readdirSync(p).sort();
      } catch {
        return;
      }
      for (const n3 of names) walk(path3.join(p, n3), base, [...ancestors, here]);
    } else if (st.isFile() && exts.has(path3.extname(p).toLowerCase()) && (isExtractExt(path3.extname(p)) ? st.size <= resolveExtractConfig(corpus).maxFileMB * 1024 * 1024 && !formatSwitchedOff(path3.extname(p), corpus) : st.size <= MAX_FILE_BYTES)) {
      const low = p.toLowerCase();
      if (!excl.some((e) => low.includes(path3.sep + e + path3.sep) || low.endsWith(path3.sep + e))) out.push(p);
    }
  };
  for (const root of corpus.paths) walk(root, root, []);
  return { files: out, skippedLinks };
}
function formatSkippedLinks(links) {
  const shown2 = links.slice(0, 5).join(", ");
  return `skipped: a link that leaves the library (${links.length}): ${shown2}${links.length > 5 ? `, and ${links.length - 5} more` : ""}. A link is followed only when it points inside the library's own folders.`;
}
function listFiles(corpus) {
  return listFilesDetailed(corpus).files;
}
function indexPath(storeDir, corpusId) {
  return path3.join(storeDir, corpusId.replace(/[^A-Za-z0-9_.-]/g, "_"), "index.json");
}
var pdfCopyDir = (storeDir, corpusId) => path3.join(path3.dirname(indexPath(storeDir, corpusId)), "pdfcopy");
var isUnderDir = (dir, f) => f === dir || f.startsWith(dir + path3.sep);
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
function headOf(file) {
  try {
    const fd = fs2.openSync(file, "r");
    try {
      const b = Buffer.alloc(64);
      return b.toString("utf8", 0, fs2.readSync(fd, b, 0, b.length, 0));
    } finally {
      fs2.closeSync(fd);
    }
  } catch {
    return "";
  }
}
function readIndexFile(file) {
  try {
    const j = JSON.parse(fs2.readFileSync(file, "utf8"));
    return j && j.version === INDEX_VERSION && j.files && typeof j.files === "object" ? j : null;
  } catch {
    return null;
  }
}
function writeIndexFile(file, corpus, files) {
  fs2.mkdirSync(path3.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`;
  try {
    fs2.writeFileSync(tmp, JSON.stringify({ version: INDEX_VERSION, corpus: corpus.id, builtAt: Date.now(), files, ...corpus.indexKey ? { key: corpus.indexKey } : {} }), { mode: 384 });
    fs2.renameSync(tmp, file);
  } catch (e) {
    try {
      fs2.unlinkSync(tmp);
    } catch {
    }
    throw e;
  }
}
function* buildSteps(corpus, storeDir) {
  const file = indexPath(storeDir, corpus.id);
  const key = file;
  const copies = pdfCopyDir(storeDir, corpus.id);
  const listed = listFilesDetailed(corpus);
  const list = listed.files.filter((f) => !isUnderDir(copies, f));
  const stats = /* @__PURE__ */ new Map();
  for (const f of list) {
    try {
      const st = corpus.root ? fs2.lstatSync(f) : fs2.statSync(f);
      if (corpus.root && !st.isFile()) continue;
      stats.set(f, st);
    } catch {
    }
  }
  const isX = (f) => isExtractExt(path3.extname(f));
  const extractTotal = [...stats.keys()].filter(isX).length;
  const sigBase = [...stats].map(([f, st]) => `${f}|${st.mtimeMs}|${st.size}`).join("\n") + "\n#" + JSON.stringify([corpus.paths, corpus.extensions, corpus.exclude, corpus.indexKey ?? null, listed.skippedLinks]);
  const ixSig = () => {
    if (!extractTotal) return "";
    try {
      return "|ix" + fs2.statSync(file).mtimeMs;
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
  let stamped = 0;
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
    const ext = path3.extname(f).toLowerCase();
    const md = isMarkdownExt(ext);
    let raw;
    if (current && old.chunkv === CHUNK_RULE_VERSION && !(md && old.mdv !== MD_HYGIENE_VERSION && showsMarkdownNoise(old.chunks))) {
      if (!(md && old.mdv !== MD_HYGIENE_VERSION && old.fmv !== MD_HYGIENE_VERSION && mayHideTopBlock(old.chunks) && opensWithRuleLine(headOf(f)))) {
        files[f] = old;
        reused++;
        continue;
      }
      try {
        raw = fs2.readFileSync(f, "utf8");
      } catch {
        files[f] = old;
        reused++;
        continue;
      }
      if (frontMatterLines(raw.split(/\r?\n/)) > 0) {
        files[f] = { ...old, fmv: MD_HYGIENE_VERSION };
        reused++;
        stamped++;
        continue;
      }
    }
    if (raw === void 0) {
      try {
        raw = fs2.readFileSync(f, "utf8");
      } catch {
        continue;
      }
    }
    const cut2 = chunkText(f, raw, ext, void 0, { hygiene: true });
    files[f] = { mtimeMs: st.mtimeMs, size: st.size, chunks: cut2, chunkv: CHUNK_RULE_VERSION, ...md && showsMarkdownNoise(cut2) ? { mdv: MD_HYGIENE_VERSION } : {}, ...md && opensWithRuleLine(raw.slice(0, 64)) ? { fmv: MD_HYGIENE_VERSION } : {} };
    reparsed++;
    yield;
  }
  const removed = prev ? Object.keys(prev.files).filter((f) => !(f in files)).length : 0;
  if (!prev || reparsed > 0 || removed > 0 || stamped > 0) {
    writeIndexFile(file, corpus, files);
    perf.indexWrites++;
  }
  const pending = [...stats.keys()].filter((f) => isX(f) && !(f in files && !stale.has(f))).length;
  const chunks = Object.entries(files).filter(([f]) => !stale.has(f)).flatMap(([, e]) => e.chunks);
  const index = { corpus, chunks, reused, reparsed, removed, extractTotal, pending, ...listed.skippedLinks.length ? { skippedLinks: listed.skippedLinks } : {} };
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

// src/pdfCopyStore.ts
import { createHash as createHash2 } from "node:crypto";
import fs4 from "node:fs";
import path5 from "node:path";

// src/metaStore.ts
import fs3 from "node:fs";
import path4 from "node:path";
var META_FILE_VERSION = 1;
var metaPath = (storeDir, corpusId) => path4.join(path4.dirname(indexPath(storeDir, corpusId)), "meta.json");
var metaSrcPath = (storeDir, corpusId) => path4.join(path4.dirname(indexPath(storeDir, corpusId)), "meta.src.json");
var isObj3 = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
function readJson2(file) {
  try {
    return JSON.parse(fs3.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
function readMetaFile(file, corpusId) {
  const j = readJson2(file);
  if (!isObj3(j) || j["version"] !== META_FILE_VERSION || j["corpus"] !== corpusId || !isObj3(j["docs"]) || typeof j["cfg"] !== "string") return null;
  return j;
}
function readSrcFile(file, corpusId) {
  const j = readJson2(file);
  if (!isObj3(j) || j["version"] !== META_FILE_VERSION || j["corpus"] !== corpusId || j["reader"] !== READER_VERSION || !isObj3(j["docs"])) return null;
  return j;
}
function writePrivateJson(file, data) {
  fs3.mkdirSync(path4.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs3.writeFileSync(tmp, JSON.stringify(data), { mode: 384 });
    fs3.chmodSync(tmp, 384);
    fs3.renameSync(tmp, file);
  } catch (e) {
    try {
      fs3.unlinkSync(tmp);
    } catch {
    }
    throw e;
  }
}
var views = /* @__PURE__ */ new Map();
function metaView(storeDir, corpusId) {
  const file = metaPath(storeDir, corpusId);
  let sig = "-";
  try {
    const st = fs3.statSync(file);
    sig = `${st.mtimeMs}:${st.size}`;
  } catch {
    views.delete(file);
    return null;
  }
  const got = views.get(file);
  if (got && got.sig === sig) return got.view;
  const mf = readMetaFile(file, corpusId);
  const view = mf ? { docs: new Map(Object.entries(mf.docs).map(([f, e]) => [f, e.meta])), cfg: mf.cfg } : null;
  views.set(file, { sig, view });
  while (views.size > 50) {
    const o = views.keys().next().value;
    if (o === void 0) break;
    views.delete(o);
  }
  return view;
}
function forgetMetaView(storeDir, corpusId) {
  views.delete(metaPath(storeDir, corpusId));
}

// src/pdfCopyStore.ts
var PDF_COPY_FILE_VERSION = 1;
var pdfCopyJsonPath = (storeDir, corpusId) => path5.join(path5.dirname(indexPath(storeDir, corpusId)), "pdfcopy.json");
var isObj4 = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
function readPdfCopyFile(file, corpusId) {
  let j;
  try {
    j = JSON.parse(fs4.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!isObj4(j) || j["version"] !== PDF_COPY_FILE_VERSION || j["corpus"] !== corpusId || !isObj4(j["entries"])) return null;
  return j;
}
var writePdfCopyFile = (file, data) => writePrivateJson(file, data);
function relInLibrary(corpus, file) {
  for (const r of corpus.root ? [corpus.root, ...corpus.paths] : corpus.paths) {
    const x = path5.relative(r, file);
    if (x && !x.startsWith("..") && !path5.isAbsolute(x)) return x;
  }
  return null;
}
function copyNameFor(corpus, file) {
  const rel = relInLibrary(corpus, file);
  if (rel) return { rel, pdf: rel + ".pdf" };
  const h = createHash2("sha256").update(file).digest("hex").slice(0, 12);
  return { rel: file, pdf: path5.join("_external", `${h}-${path5.basename(file)}.pdf`) };
}
function pdfCopyPathFor(corpus, storeDir, file) {
  const dir = pdfCopyDir(storeDir, corpus.id);
  const out = path5.join(dir, copyNameFor(corpus, file).pdf);
  if (isUnderDir(dir, out) && out !== dir) return out;
  return path5.join(dir, "_external", createHash2("sha256").update(file).digest("hex").slice(0, 12) + "-" + path5.basename(file) + ".pdf");
}
function writePrivateBytes(file, data) {
  fs4.mkdirSync(path5.dirname(file), { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs4.writeFileSync(tmp, data, { mode: 384 });
    fs4.chmodSync(tmp, 384);
    fs4.renameSync(tmp, file);
  } catch (e) {
    try {
      fs4.unlinkSync(tmp);
    } catch {
    }
    throw e;
  }
}
function removeCopyFile(dir, file) {
  if (!isUnderDir(dir, file) || file === dir) return;
  try {
    fs4.unlinkSync(file);
  } catch {
    return;
  }
  for (let d = path5.dirname(file); isUnderDir(dir, d) && d !== dir; d = path5.dirname(d)) {
    try {
      fs4.rmdirSync(d);
    } catch {
      break;
    }
  }
}
function sweepCopies(dir, keep) {
  let n3 = 0;
  const walk = (d) => {
    let names;
    try {
      names = fs4.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of names) {
      const p = path5.join(d, e.name);
      if (e.isDirectory()) {
        walk(p);
        try {
          fs4.rmdirSync(p);
        } catch {
        }
      } else if (e.isFile() && !keep.has(path5.relative(dir, p))) {
        try {
          fs4.unlinkSync(p);
          n3++;
        } catch {
        }
      }
    }
  };
  walk(dir);
  return n3;
}
var views2 = /* @__PURE__ */ new Map();
function pdfCopyView(storeDir, corpusId) {
  const f = pdfCopyJsonPath(storeDir, corpusId);
  let sig = "-";
  try {
    const st = fs4.statSync(f);
    sig = `${st.mtimeMs}:${st.size}`;
  } catch {
    views2.delete(f);
    return null;
  }
  const got = views2.get(f);
  if (got && got.sig === sig) return got.file;
  const file = readPdfCopyFile(f, corpusId);
  views2.set(f, { sig, file });
  while (views2.size > 50) {
    const o = views2.keys().next().value;
    if (o === void 0) break;
    views2.delete(o);
  }
  return file;
}
var forgetPdfCopyView = (storeDir, corpusId) => {
  views2.delete(pdfCopyJsonPath(storeDir, corpusId));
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
var SENTENCE_BREAK = /(?<=[.!?])(?<!\b(?:No|no|Rev|Fig|Sec)\.(?=\s+(?:[(\[]|[^\s|]*\d)))\s+/;
var LABEL = /^(?:[A-Za-z][A-Za-z .\/-]{0,24}:\s*\S|(?:document|doc|revision|rev|owner|issued|approved|approver|author|version|page|date|status|effective|supersedes|next review|classification)\b)/i;
var CONTROL = /^(?:document|doc|revision|rev|owner|issued|approved|approver|author|version|page|date|status|effective|supersedes|next review|classification)\b/i;
var DOCUMENT_NUMBER = /^(?:document|doc)\b\.?\s*(?:no\b|number\b|#)/i;
var wordsOf = (f) => f.split(/\s+/).filter(Boolean).length;
var fieldsOf = (line) => line.split("|").map((f) => f.trim()).filter(Boolean);
var isHeaderField = (f) => wordsOf(f) <= 6 && (!/[.!?]$/.test(f) || /\b(?:no|rev)\.$/i.test(f)) && (LABEL.test(f) || /\d/.test(f));
function headerLines(lines) {
  const head = lines.map((l) => /^#{1,6}\s/.test(l));
  const field = lines.map((l, i) => !head[i] && fieldsOf(l).length > 0 && fieldsOf(l).every(isHeaderField));
  for (let i = 0; i < lines.length; i++) {
    if (!field[i]) continue;
    const run = [i];
    let j = i + 1;
    for (; j < lines.length && (field[j] || !lines[j]); j++) if (field[j]) run.push(j);
    const fields = run.flatMap((k) => fieldsOf(lines[k]));
    if (fields.some((f) => DOCUMENT_NUMBER.test(f)) || fields.filter((f) => CONTROL.test(f)).length >= 2) {
      for (const k of run) head[k] = true;
      let p = i - 1;
      while (p >= 0 && !lines[p]) p--;
      if (p >= 0 && wordsOf(lines[p]) <= 8 && !/[.!?:]$/.test(lines[p])) head[p] = true;
    }
    i = j - 1;
  }
  return head;
}
function sentencesOf(text2) {
  const flat = text2.replace(/\s+/g, " ");
  const lines = text2.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const head = headerLines(lines);
  const prose = [];
  let at = 0;
  lines.forEach((l, i) => {
    if (!l) return;
    const start = flat.indexOf(l, at);
    at = start + l.length;
    if (!head[i]) prose.push([start, at]);
  });
  let from = 0;
  return flat.split(SENTENCE_BREAK).filter((s) => s.length > 20).map((s) => {
    const start = flat.indexOf(s, from);
    from = start + s.length;
    return { s, header: !prose.some(([a, b]) => a < from && b > start) };
  });
}
function isHeaderBlock(text2) {
  const body = text2.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  const fields = body.split(/\s*\|\s*|\s*\n+\s*/).map((f) => f.trim()).filter(Boolean);
  const total = fields.reduce((n3, f) => n3 + wordsOf(f), 0);
  if (fields.length < 3 || total === 0) return false;
  const head = fields.filter((f) => wordsOf(f) <= 6 && !/[.!?]$/.test(f) && (LABEL.test(f) || /\d/.test(f)));
  return head.length >= 3 && head.reduce((n3, f) => n3 + wordsOf(f), 0) >= total * 0.6;
}
function extractiveAnswer(query, hits, searched) {
  if (!hits.length) return { text: searched?.length ? `No passage in ${searched.join(", ")} matches that question. The search matches the question's own words and close meanings, so try other words; a passages-only search uses the same engine.` : "No passage in the library matches that question.", mode: "extractive", sources: [] };
  const q = new Set(tokenize(query));
  const lines = [];
  const top = Math.max(...hits.slice(0, 3).map((h) => h.score));
  let used = 0;
  const cuts = hits.map((h) => sentencesOf(h.text));
  const proseOf = cuts.map((c) => c.filter((x) => !x.header).map((x) => x.s));
  const anyProse = proseOf.some((p) => p.length > 0);
  for (let i = 0; i < hits.length && used < 3; i++) {
    const h = hits[i];
    if (isHeaderBlock(h.text) && hits.some((x, j) => j > i && x.file === h.file && !isHeaderBlock(x.text) && proseOf[j].length > 0)) continue;
    if (anyProse && cuts[i].length > 0 && proseOf[i].length === 0) continue;
    const first = used === 0;
    used++;
    if (!first && h.score < top * 0.5) continue;
    const sentences = anyProse ? proseOf[i] : cuts[i].map((x) => x.s);
    const ranked = sentences.map((s, k) => ({ s, i: k, hit: tokenize(s).filter((t) => q.has(t)).length })).sort((a, b) => b.hit - a.hit || a.i - b.i);
    const take = ranked.filter((r) => r.hit > 0).slice(0, 2).sort((a, b) => a.i - b.i).map((r) => r.s);
    const body = (take.length ? take : sentences.slice(0, 1)).join(" ").slice(0, 420);
    if (body) lines.push(`${body} [${h.n}]`);
  }
  return { text: lines.join("\n\n"), mode: "extractive", sources: sources(hits) };
}
function whyUnreachable(e) {
  const text2 = `${String(e?.message ?? "")} ${String(e?.cause?.message ?? "")}`.toLowerCase();
  if (/redirect/.test(text2)) return "the endpoint answered with a redirect, which is never followed";
  if (e?.name === "TimeoutError" || /timeout|timed out|aborted/.test(text2)) return "no answer within 60 seconds";
  if (/invalid url|failed to parse url|invalid_url/.test(text2) || e?.cause?.code === "ERR_INVALID_URL" || e?.code === "ERR_INVALID_URL") return "the endpoint address is not a valid URL";
  return "the connection failed";
}
var MAX_ANSWER_PASSAGES = 20;
var MIN_PASSAGE_CHARS = 100;
var DEFAULT_ANSWER_PASSAGES = 6;
var DEFAULT_CONTEXT_CHARS = 9e3;
function answerReads(cfg) {
  const out = { passages: DEFAULT_ANSWER_PASSAGES, passagesSet: false, maxPassageChars: null, maxContextChars: cfg?.maxContextChars ?? DEFAULT_CONTEXT_CHARS, problems: [] };
  const k = cfg?.passages;
  if (k !== void 0) {
    if (typeof k === "number" && Number.isInteger(k) && k >= 1 && k <= MAX_ANSWER_PASSAGES) {
      out.passages = k;
      out.passagesSet = true;
    } else out.problems.push(`"passages" in the "answer" block must be a whole number from 1 to ${MAX_ANSWER_PASSAGES}`);
  }
  const c = cfg?.maxPassageChars;
  if (c !== void 0) {
    if (typeof c === "number" && Number.isInteger(c) && c >= MIN_PASSAGE_CHARS) out.maxPassageChars = c;
    else out.problems.push(`"maxPassageChars" in the "answer" block must be a whole number of at least ${MIN_PASSAGE_CHARS}`);
  }
  return out;
}
var OWN_FIELDS = /* @__PURE__ */ new Set(["model", "messages", "stream", "tools", "temperature"]);
var MAX_PARAMS = 8;
function answerSettings(cfg) {
  const out = { params: {} };
  if (!cfg) return out;
  const bad2 = (problem) => ({ params: {}, problem });
  if (cfg.temperature !== void 0) {
    if (typeof cfg.temperature !== "number" || !Number.isFinite(cfg.temperature) || cfg.temperature < 0 || cfg.temperature > 2) return bad2('"temperature" in the "answer" block must be a number from 0 to 2');
    out.temperature = cfg.temperature;
  }
  if (cfg.params !== void 0) {
    const p = cfg.params;
    if (typeof p !== "object" || p === null || Array.isArray(p)) return bad2('"params" in the "answer" block must be an object of extra request fields, for example { "reasoning_effort": "none" }');
    const keys = Object.keys(p);
    if (keys.length > MAX_PARAMS) return bad2(`"params" in the "answer" block may hold at most ${MAX_PARAMS} fields`);
    for (const k of keys) {
      if (!/^[a-z_]{1,40}$/.test(k)) return bad2('a name in "params" of the "answer" block must be 1 to 40 lower-case letters or underscores');
      if (OWN_FIELDS.has(k)) return bad2(`"${k}" cannot be set in "params" of the "answer" block (${k === "temperature" ? 'use "temperature" in the block' : "the package sets it"})`);
      const v = p[k];
      if (!(typeof v === "string" && v.length <= 200) && !(typeof v === "number" && Number.isFinite(v)) && typeof v !== "boolean") return bad2(`the value of "${k}" in "params" of the "answer" block must be text (up to 200 characters), a number or true/false`);
      out.params[k] = v;
    }
  }
  return out;
}
function settingsLabel(s) {
  const parts = [...s.temperature !== void 0 ? [`temperature ${s.temperature}`] : [], ...Object.keys(s.params).length ? [`extra settings: ${Object.keys(s.params).join(", ")}`] : []];
  return parts.length ? ` (${parts.join("; ")})` : "";
}
function refusedSettings(body, sent) {
  let named = "";
  try {
    const j = JSON.parse(body);
    if (typeof j?.error?.param === "string") named = j.error.param;
  } catch {
  }
  const lower = body.toLowerCase();
  const hit = sent.filter((k) => k === named || new RegExp(`(^|[^a-z_])${k}([^a-z_]|$)`).test(lower));
  return hit;
}
async function answer(query, hits, cfg, env = process.env, fetchFn = fetch, searched) {
  const base = extractiveAnswer(query, hits, searched);
  if (!hits.length || cfg?.provider !== "openai-compatible" || !cfg.baseUrl || !cfg.model) return base;
  const reads = answerReads(cfg);
  const max = reads.maxContextChars;
  const cut2 = reads.maxPassageChars;
  let used = 0;
  const ctx = [];
  for (const h of hits) {
    const block = `[${h.n}] ${h.cite ?? `${h.rel}${h.heading ? " \u203A " + h.heading : ""}`}
${cut2 === null ? h.text : h.text.slice(0, cut2)}`;
    if (used + block.length > max) break;
    ctx.push(block);
    used += block.length;
  }
  const ignored = reads.problems.length ? `${reads.problems.join("; ")} (ignored)` : void 0;
  const set = answerSettings(cfg);
  if (set.problem) return { ...base, note: `the answer model is not used: ${set.problem}; showing the extracted passages` };
  try {
    const key = cfg.apiKeyEnv ? env[cfg.apiKeyEnv] : void 0;
    const url = cfg.baseUrl.replace(/\/+$/, "") + "/chat/completions";
    const messages = [
      { role: "system", content: "Answer the question using ONLY the numbered passages. Cite every claim as [n]. If the passages do not contain the answer, say so. Be brief." },
      { role: "user", content: `Passages:

${ctx.join("\n\n")}

Question: ${query}` }
    ];
    const names = [...set.temperature !== void 0 ? ["temperature"] : [], ...Object.keys(set.params)];
    const send = (withSettings) => fetchFn(url, {
      method: "POST",
      signal: AbortSignal.timeout(6e4),
      redirect: "error",
      // (a redirect is never followed: the passages go to the endpoint that was configured and judged private, never to the host it points to)
      headers: { "content-type": "application/json", ...key ? { authorization: `Bearer ${key}` } : {} },
      body: JSON.stringify({ model: cfg.model, ...withSettings ? { ...set.temperature !== void 0 ? { temperature: set.temperature } : {}, ...set.params } : {}, messages })
    });
    let res = await send(true);
    let retried;
    if (res.status === 400 && names.length) {
      let text3 = "";
      try {
        text3 = (await res.text()).slice(0, 4e3);
      } catch {
      }
      const named = refusedSettings(text3, names);
      const which = (named.length ? named : names).slice(0, 3).join(", ").slice(0, 120);
      res = await send(false);
      if (res.ok) retried = `the answer model refused the setting${(named.length ? named : names).length === 1 ? "" : "s"} ${which}; remove ${(named.length ? named : names).slice(0, 3).map((k) => `"${k}"`).join(", ")} from the answer block (this answer was made without ${(named.length ? named : names).length === 1 ? "it" : "them"})`.slice(0, 220);
    }
    if (!res.ok) return { ...base, note: `answer model returned HTTP ${res.status}; showing the extracted passages` };
    const body = await res.json();
    const text2 = body.choices?.[0]?.message?.content?.trim();
    const said = [retried, ignored].filter(Boolean).join("; ");
    return text2 ? { text: text2, mode: "model", sources: sources(hits.slice(0, ctx.length)), ...said ? { note: said } : {} } : { ...base, note: "answer model returned no text; showing the extracted passages" };
  } catch (e) {
    return { ...base, note: `answer model unreachable (${whyUnreachable(e)}); showing the extracted passages` };
  }
}

// src/embed/localEmbedder.ts
import fs5 from "node:fs";
import path6 from "node:path";
import { fileURLToPath as fileURLToPath2, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
var COLD_QUERY_WAIT_MS = 3e3;
var LOAD_WAIT_ENV = "LIBRARIAN_LOAD_WAIT_SEC";
var LOAD_FAILURE_MS = 6e4;
var DEFAULT_LOAD_TIMEOUT_MS = 6e4;
var CLOSE_WAIT_MS = 2e3;
var MAX_LOAD_WAIT_SEC = 3600;
function coldWaitFromEnv(env = process.env) {
  const sec = Number(env[LOAD_WAIT_ENV] ?? "");
  return Number.isFinite(sec) && sec > 0 ? Math.round(Math.min(sec, MAX_LOAD_WAIT_SEC) * 1e3) : DEFAULT_LOAD_TIMEOUT_MS;
}
var coldWaitOf = (o) => o?.coldWaitMs !== void 0 ? { coldWaitMs: o.coldWaitMs } : {};
function defaultEmbedWorkerFile(fromUrl = import.meta.url) {
  try {
    const f = path6.join(path6.dirname(fileURLToPath2(fromUrl)), "embedWorker.js");
    return fs5.statSync(f).isFile() ? f : null;
  } catch {
    return null;
  }
}
function within2(p, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    p.then(() => {
      clearTimeout(t);
      resolve();
    }, () => {
      clearTimeout(t);
      resolve();
    });
  });
}
var InlineTransport = class {
  thread = "inline";
  engine;
  rerankers;
  constructor(init, factory) {
    this.engine = new LocalEngine(init, factory);
    this.rerankers = new RerankEngines(factory);
  }
  send(req) {
    return serve(this.engine, req, this.rerankers);
  }
  async close(waitMs = CLOSE_WAIT_MS) {
    await within2(this.engine.close().then(() => this.rerankers.closeAll()), waitMs);
  }
};
var WorkerTransport = class {
  constructor(file, init, onExit) {
    this.file = file;
    this.init = init;
    this.onExit = onExit;
  }
  thread = "worker";
  worker = null;
  pending = /* @__PURE__ */ new Map();
  start() {
    disableRuntimeTelemetry();
    const w = new Worker(pathToFileURL(this.file), { name: "librarian-embed" });
    w.on("message", (m) => {
      if ("type" in m) return;
      const done = this.pending.get(m.id);
      if (done) {
        this.pending.delete(m.id);
        done(m);
      }
    });
    w.on("error", () => {
    });
    w.on("exit", () => {
      if (this.worker !== w) return;
      this.worker = null;
      const all = [...this.pending];
      this.pending.clear();
      for (const [id, done] of all) done({ id, ok: false, error: { kind: "stopped", message: "the embedding worker stopped unexpectedly", fix: "look at the last lines the process printed; if the machine is short of memory, free some and ask again" } });
      this.onExit();
    });
    w.unref();
    w.postMessage({ type: "init", init: this.init });
    return w;
  }
  send(req) {
    return new Promise((resolve) => {
      let w;
      try {
        w = this.worker ?? (this.worker = this.start());
      } catch (e) {
        resolve({ id: req.id, ok: false, error: { kind: "load", message: `the embedding worker could not start: ${String(e?.message ?? e).slice(0, 120)}` } });
        return;
      }
      this.pending.set(req.id, resolve);
      try {
        w.postMessage(req);
      } catch (e) {
        this.pending.delete(req.id);
        resolve({ id: req.id, ok: false, error: { kind: "run", message: `the embedding request could not be sent: ${String(e?.message ?? e).slice(0, 120)}` } });
      }
    });
  }
  closeSeq = 0;
  async close(waitMs = CLOSE_WAIT_MS) {
    const w = this.worker;
    this.worker = null;
    if (w) {
      const id = -++this.closeSeq;
      const answered = new Promise((resolve) => {
        this.pending.set(id, () => resolve());
      });
      try {
        w.postMessage({ id, op: "close" });
      } catch {
        this.pending.delete(id);
      }
      await within2(answered, waitMs);
      this.pending.delete(id);
      await within2(w.terminate(), CLOSE_WAIT_MS);
    }
    const all = [...this.pending];
    this.pending.clear();
    for (const [id, done] of all) done({ id, ok: false, error: { kind: "stopped", message: "the embedder was closed" } });
  }
};
var newTrack = (kind) => ({ kind, info: null, failure: null, loadStart: null });
var rerankKey = (i) => JSON.stringify([i.modelDir, i.modelFile, i.threads, i.runtimeDir ?? "", i.runtimeFrom ?? "", i.backendModule ?? ""]);
var REMEMBERED = /* @__PURE__ */ new Set(["runtime", "model-dir", "model-file", "tokenizer", "tokenizer-unsupported", "load"]);
var LocalEmbedder = class {
  constructor(init, make, thread) {
    this.init = init;
    this.make = make;
    this.threadKind = thread;
  }
  transport = null;
  queue = [];
  current = null;
  seq = 0;
  closed = false;
  closing = null;
  /** who named this embedder through `LocalOpts.owner` (a `createLibrarian` instance); the last one to close releases it */
  owners = /* @__PURE__ */ new Set();
  /** set by `getLocalEmbedder`: takes this embedder out of its registry */
  onClosed = null;
  own = newTrack("embedding");
  rr = /* @__PURE__ */ new Map();
  threadKind;
  get loadedInfo() {
    return this.own.info;
  }
  stateOf(t) {
    const f = t.failure;
    return { loaded: !!t.info, loading: t.loadStart !== null && !t.info, thread: this.threadKind, info: t.info, ...t.loadStart !== null && !t.info ? { loadingMs: Date.now() - t.loadStart } : {}, ...f ? { failure: { kind: f.error.kind, message: f.error.message, ...f.error.fix ? { fix: f.error.fix } : {}, at: new Date(f.at).toISOString() } } : {} };
  }
  state() {
    return this.stateOf(this.own);
  }
  /** The state of one reranker in this worker (nothing loaded, nothing failed, until it is used). */
  rerankState(target) {
    return this.stateOf(this.rr.get(rerankKey(target)) ?? newTrack("reranking"));
  }
  enqueue(req, priority, timeoutMs, what, track = this.own, coldWaitMs) {
    if (this.closed) return Promise.reject(new LocalEmbedError("stopped", track.kind === "reranking" ? "the reranker was closed" : "the embedder was closed"));
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const warm = !!track.info;
      const short2 = Math.min(what === "load" ? COLD_QUERY_WAIT_MS : timeoutMs, COLD_QUERY_WAIT_MS, coldWaitMs ?? COLD_QUERY_WAIT_MS);
      const cold = !warm && (what === "question" || what === "load" && coldWaitMs !== void 0);
      const wait = !cold ? timeoutMs : coldWaitMs === void 0 ? short2 : track.loadStart === null ? coldWaitMs : Math.max(short2, coldWaitMs - (Date.now() - track.loadStart));
      const job = { req: { ...req, id }, priority, track, resolve, reject, state: "queued", timer: setTimeout(() => {
        const behindLoad = coldWaitMs !== void 0 && !track.info && job.state === "queued" && !!this.current && !this.current.track.info && this.current.track.loadStart !== null;
        if (job.state === "queued") this.queue = this.queue.filter((j) => j !== job);
        else job.state = "abandoned";
        const loading = !track.info && track.loadStart !== null;
        const soFar = loading ? Math.round((Date.now() - track.loadStart) / 100) / 10 : 0;
        const stillLoading = coldWaitMs === void 0 ? `the ${track.kind} model is still loading (${soFar} s so far); it keeps loading and the next question will find it ready` : `the ${track.kind} model had not finished loading after ${Math.max(soFar, Math.round(wait / 100) / 10)} s; ${Math.round(coldWaitMs / 100) / 10} s is the longest this run waits for it (${LOAD_WAIT_ENV} changes the limit)`;
        reject(new LocalEmbedError("timeout", loading || behindLoad ? stillLoading : `the local ${track.kind === "reranking" ? "reranker" : "embedder"} did not answer within ${Math.round(wait / 100) / 10} s`));
      }, wait) };
      if (priority === "query") {
        const at = this.queue.findIndex((j) => j.priority === "index");
        if (at < 0) this.queue.push(job);
        else this.queue.splice(at, 0, job);
      } else this.queue.push(job);
      this.pump();
    });
  }
  pump() {
    if (this.current || this.closed) return;
    const job = this.queue.shift();
    if (!job) return;
    this.current = job;
    job.state = "sent";
    const tr = this.transport ??= this.make(() => {
      this.transport = null;
      for (const t2 of [this.own, ...this.rr.values()]) {
        t2.info = null;
        t2.loadStart = null;
      }
    });
    const t = job.track;
    if (!t.info && t.loadStart === null) t.loadStart = Date.now();
    void tr.send(job.req).then((r) => {
      if (this.closed) return;
      this.current = null;
      clearTimeout(job.timer);
      if (r.ok && r.info) {
        t.info = r.info;
        t.failure = null;
      }
      if (!r.ok) {
        if (!t.info) t.loadStart = null;
        const le = new LocalEmbedError(r.error.kind, r.error.message, r.error.fix);
        if (REMEMBERED.has(le.kind)) t.failure = { error: le, at: Date.now() };
        if (job.state !== "abandoned") job.reject(le);
      } else if (job.state !== "abandoned") job.resolve(r);
      this.pump();
    });
  }
  remembered(t = this.own) {
    const f = t.failure;
    return f && Date.now() - f.at < LOAD_FAILURE_MS ? f.error : null;
  }
  /** Load the model now (a host calls this at start-up). `retry` forgets a remembered failure first. `coldWaitMs` (a one-shot process, see LocalOpts) replaces `timeoutMs` as the limit of the load. Resolves with what the engine knows about itself. */
  async prepare(o = {}) {
    if (o.retry) this.own.failure = null;
    if (this.own.info) return this.own.info;
    const bad2 = this.remembered();
    if (bad2) throw bad2;
    const r = await this.enqueue({ op: "load" }, "query", o.timeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS, "load", this.own, o.coldWaitMs);
    return r.result;
  }
  /** One vector per text, in order, normalised (not yet stored as int8). A question (`priority: 'query'`) goes ahead of queued indexing batches. */
  async embed(texts, o) {
    const bad2 = this.remembered();
    if (bad2 && !this.own.info) throw bad2;
    let first = !this.own.info && o.priority === "index";
    if (first && o.coldWaitMs !== void 0) {
      await this.prepare({ coldWaitMs: o.coldWaitMs });
      first = false;
    }
    const r = await this.enqueue({ op: "embed", texts, pooling: o.pooling, maxTokens: o.maxTokens, batch: o.batch }, o.priority, first ? Math.max(o.timeoutMs, DEFAULT_LOAD_TIMEOUT_MS) : o.timeoutMs, o.priority === "query" ? "question" : "batch", this.own, o.coldWaitMs);
    return r.result;
  }
  rerankTrack(target) {
    const k = rerankKey(target);
    let t = this.rr.get(k);
    if (!t) {
      t = newTrack("reranking");
      this.rr.set(k, t);
    }
    return t;
  }
  /** 0.12.0: load a reranker (one more session in this worker) now; `retry` forgets a remembered failure first. */
  async prepareRerank(target, o = {}) {
    const t = this.rerankTrack(target);
    if (o.retry) t.failure = null;
    if (t.info) return t.info;
    const bad2 = this.remembered(t);
    if (bad2) throw bad2;
    const r = await this.enqueue({ op: "rerank-load", target }, "query", o.timeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS, "load", t, o.coldWaitMs);
    return r.result;
  }
  /** 0.12.0: one score per passage, in order (raw logits of a cross-encoder). A rerank is a QUESTION: it goes ahead of queued indexing batches, and one that finds the model not loaded waits at most COLD_QUERY_WAIT_MS (or `coldWaitMs`, see LocalOpts). */
  async rerank(target, query, texts, o) {
    const t = this.rerankTrack(target);
    const bad2 = this.remembered(t);
    if (bad2 && !t.info) throw bad2;
    const r = await this.enqueue({ op: "rerank", target, query, texts, maxTokens: o.maxTokens, batch: o.batch }, "query", o.timeoutMs, "question", t, o.coldWaitMs);
    return r.result;
  }
  get isClosed() {
    return this.closed;
  }
  /** True while a model is being created (a native call that cannot be cancelled: stopping the thread inside it makes the runtime abort the whole process): the embedder's or a reranker's. */
  get loading() {
    return [this.own, ...this.rr.values()].some((t) => t.loadStart !== null && !t.info);
  }
  /** Release the model and stop the worker. Work waiting in the queue and the request under way are rejected as `stopped`; the worker is asked to release the model first and is stopped after at most `CLOSE_WAIT_MS`
   *  even if it does not answer. A load that is still running is the one thing that cannot be cut off safely (the runtime aborts the process when its thread is stopped inside the native call that creates the session):
   *  `loadWaitMs` lets a command-line run wait that long for it instead (default `CLOSE_WAIT_MS`: a host that closes while the model loads accepts that risk). A closed embedder is not handed out again (`getLocalEmbedder` makes a new one) and answers every call with `stopped`. Safe to call twice. */
  close(o = {}) {
    if (this.closing) return this.closing;
    const waitMs = this.loading && o.loadWaitMs !== void 0 ? Math.max(o.loadWaitMs, CLOSE_WAIT_MS) : CLOSE_WAIT_MS;
    this.closed = true;
    this.onClosed?.();
    this.onClosed = null;
    const stopped = () => new LocalEmbedError("stopped", "the embedder was closed");
    for (const j of this.queue.splice(0)) {
      clearTimeout(j.timer);
      j.reject(stopped());
    }
    const cur = this.current;
    this.current = null;
    if (cur) {
      clearTimeout(cur.timer);
      const was = cur.state;
      cur.state = "abandoned";
      if (was === "sent") cur.reject(stopped());
    }
    const tr = this.transport;
    this.transport = null;
    this.own.info = null;
    this.own.loadStart = null;
    this.rr.clear();
    return this.closing = tr ? tr.close(waitMs).catch(() => void 0) : Promise.resolve();
  }
};
var registry = /* @__PURE__ */ new Map();
var byFactory = /* @__PURE__ */ new WeakMap();
var live = /* @__PURE__ */ new Set();
var workerOf = /* @__PURE__ */ new WeakMap();
var initOf = (t, o) => ({ modelDir: t.modelDir, modelFile: t.modelFile, threads: t.threads, ...t.runtimeDir ? { runtimeDir: t.runtimeDir } : {}, cwd: o.cwd ?? process.cwd(), ...o.runtimeFrom ? { runtimeFrom: o.runtimeFrom } : {}, ...o.backendModule ? { backendModule: o.backendModule } : {} });
function getLocalEmbedder(t, o = {}) {
  const init = initOf(t, o);
  const key = JSON.stringify([init.modelDir, init.modelFile, init.threads, init.runtimeDir ?? "", init.runtimeFrom ?? "", init.backendModule ?? "", o.workerFile === void 0 ? "" : String(o.workerFile)]);
  const store = o.backend ? byFactory.get(o.backend) ?? byFactory.set(o.backend, /* @__PURE__ */ new Map()).get(o.backend) : registry;
  const hit = store.get(key);
  if (hit && !hit.isClosed) {
    if (o.owner) hit.owners.add(o.owner);
    return hit;
  }
  const file = o.backend ? null : o.workerFile === void 0 ? defaultEmbedWorkerFile() : o.workerFile;
  disableRuntimeTelemetry();
  const make = (onExit) => file ? new WorkerTransport(file, init, onExit) : new InlineTransport(init, o.backend);
  const em = new LocalEmbedder(init, make, file ? "worker" : "inline");
  store.set(key, em);
  live.add(em);
  workerOf.set(em, o.workerFile === void 0 ? "" : String(o.workerFile));
  em.onClosed = () => {
    live.delete(em);
    if (store.get(key) === em) store.delete(key);
  };
  if (o.owner) em.owners.add(o.owner);
  return em;
}
async function releaseLocalEmbedders(owner) {
  const mine = [...live].filter((e) => e.owners.has(owner));
  await Promise.all(mine.map((e) => {
    e.owners.delete(owner);
    return e.owners.size === 0 ? e.close() : Promise.resolve();
  }));
}
async function closeLocalEmbedders(o = {}) {
  const all = [...live];
  registry.clear();
  await Promise.all(all.map((e) => e.close(o)));
}
var LocalReranker = class {
  constructor(host, init) {
    this.host = host;
    this.init = init;
  }
  /** load the model now; resolves with the hashes and the load time */
  prepare(o = {}) {
    return this.host.prepareRerank(this.init, o);
  }
  /** one raw logit per passage, in order */
  score(query, texts, o) {
    return this.host.rerank(this.init, query, texts, o);
  }
  state() {
    return this.host.rerankState(this.init);
  }
  get loadedInfo() {
    return this.host.rerankState(this.init).info;
  }
};
function getLocalReranker(t, o = {}) {
  const host = findHost(o);
  if (host) {
    if (o.owner) host.owners.add(o.owner);
  }
  return new LocalReranker(host ?? getLocalEmbedder(t, o), initOf(t, o));
}
function peekLocalReranker(t, o = {}) {
  const host = findHost(o);
  return host ? new LocalReranker(host, initOf(t, o)) : null;
}
function findHost(o) {
  const store = o.backend ? byFactory.get(o.backend) : registry;
  const wk = o.workerFile === void 0 ? "" : String(o.workerFile);
  for (const e of store?.values() ?? []) if (!e.isClosed && workerOf.get(e) === wk) return e;
  return void 0;
}

// src/embed.ts
import path7 from "node:path";
var DEFAULT_QUERY_TIMEOUT_MS = 4e3;
var DEFAULT_INDEX_TIMEOUT_MS = 3e4;
var DEFAULT_BATCH = 32;
var DEFAULT_SEMANTIC_MIN = 0.3;
var DEFAULT_NEURAL_DEPTH = 24;
var DEFAULT_WORDS_FLOOR = 0.2;
var DEFAULT_LOCAL_THREADS = 2;
var DEFAULT_LOCAL_BATCH = 8;
var DEFAULT_LOCAL_MAX_TOKENS = 512;
var DEFAULT_LOCAL_QUERY_TIMEOUT_MS = 8e3;
var DEFAULT_LOCAL_INDEX_TIMEOUT_MS = 12e4;
var GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
var GEMINI_DOCUMENT_TASK = "RETRIEVAL_DOCUMENT";
var GEMINI_QUERY_TASK = "RETRIEVAL_QUERY";
var GEMINI_MAX_BATCH = 100;
var GEMINI_MAX_TEXT_CHARS = 8e3;
var GEMINI_MAX_TITLE_CHARS = 200;
var DEFAULT_RATE_LIMIT_WAIT_MS = 6e5;
var LOCAL_HOST = "in-process";
function embeddingKilled(env = process.env) {
  return ["off", "0", "false", "no"].includes(String(env["LIBRARIAN_EMBEDDING"] ?? "").trim().toLowerCase());
}
var ENV_NAME2 = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
var isInt3 = (v, lo, hi) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
var isNum = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
var ENGINES = ["auto", "sgrep", "embedding", "both"];
function engineOf(cfg, corpus) {
  const own = typeof corpus.semantic === "object" && corpus.semantic ? corpus.semantic.engine : void 0;
  const e = own ?? cfg.semantic?.engine;
  return e && ENGINES.includes(e) ? e : "auto";
}
function resolveEmbedding(cfg, corpus, env = process.env) {
  const own = corpus.embedding;
  if (!cfg.embedding && !(own && typeof own === "object")) return { kind: "none" };
  if (own === false) return { kind: "off", reason: 'switched off for this library ("embedding": false)' };
  if (corpus.semantic === false) return { kind: "off", reason: "semantic search is off for this library" };
  if (embeddingKilled(env)) return { kind: "off", reason: "switched off with LIBRARIAN_EMBEDDING=off", killed: true };
  const engine = engineOf(cfg, corpus);
  if (engine === "sgrep") return { kind: "off", reason: "the engine for this library is sgrep" };
  const b = { ...cfg.embedding, ...own && typeof own === "object" ? own : {} };
  const bad2 = (reason) => ({ kind: "invalid", reason });
  if (b.provider !== void 0 && b.provider !== "openai-compatible" && b.provider !== "local" && b.provider !== "gemini") return bad2('provider must be "openai-compatible", "gemini" or "local"');
  const local = b.provider === "local";
  const gemini = b.provider === "gemini";
  let url;
  if (gemini && (b.baseUrl === void 0 || b.baseUrl === "")) b.baseUrl = GEMINI_BASE_URL;
  if (!local) {
    if (typeof b.baseUrl !== "string" || !b.baseUrl) return bad2("baseUrl is required (for example http://127.0.0.1:11434/v1)");
    try {
      url = new URL(b.baseUrl);
    } catch {
      return bad2("baseUrl is not a valid URL");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return bad2("baseUrl must start with http:// or https://");
    if (url.username || url.password) return bad2("baseUrl must not contain a user name or password (put the key in an environment variable and name it in apiKeyEnv)");
  }
  if (typeof b.model !== "string" || !b.model.trim()) return bad2("model is required");
  const model = gemini ? b.model.trim().replace(/^models\//, "") : b.model.trim();
  if (gemini && /^gemini-embedding-2/.test(model)) return bad2(`${model} takes no task type, so provider "gemini" cannot use it: use gemini-embedding-001, or provider "openai-compatible"`);
  if (b.apiKeyEnv !== void 0 && (typeof b.apiKeyEnv !== "string" || !ENV_NAME2.test(b.apiKeyEnv))) return bad2("apiKeyEnv must be the NAME of an environment variable (the key itself must never be written in a configuration file)");
  if (b.dimensions !== void 0 && !isInt3(b.dimensions, 1, 16384)) return bad2("dimensions must be a whole number between 1 and 16384");
  if (b.batch !== void 0 && !isInt3(b.batch, 1, 512)) return bad2("batch must be a whole number between 1 and 512");
  if (gemini && b.batch !== void 0 && b.batch > GEMINI_MAX_BATCH) return bad2(`batch must be at most ${GEMINI_MAX_BATCH} for provider "gemini"`);
  if (b.rateLimitWaitMs !== void 0 && !isNum(b.rateLimitWaitMs, 0, 864e5)) return bad2("rateLimitWaitMs must be between 0 and 86400000");
  if (b.timeoutMs !== void 0 && !isNum(b.timeoutMs, 100, 6e5)) return bad2("timeoutMs must be between 100 and 600000");
  if (b.quantize !== void 0 && b.quantize !== "int8" && b.quantize !== "float32") return bad2('quantize must be "int8" or "float32"');
  if (b.semanticMin !== void 0 && !isNum(b.semanticMin, -1, 1)) return bad2("semanticMin must be a number between -1 and 1");
  if (b.depth !== void 0 && !isInt3(b.depth, 1, 200)) return bad2("depth must be a whole number between 1 and 200");
  if (b.wordsFloor !== void 0 && !isNum(b.wordsFloor, 0, 1)) return bad2("wordsFloor must be a number between 0 and 1");
  for (const k of ["queryPrefix", "documentPrefix"]) if (b[k] !== void 0 && (typeof b[k] !== "string" || b[k].length > 200)) return bad2(`${k} must be a text of at most 200 characters`);
  let ls;
  if (local) {
    if (typeof b.modelDir !== "string" || !b.modelDir.trim()) return bad2("modelDir is required for the local provider (the absolute folder that holds the model file and tokenizer.json)");
    if (!path7.isAbsolute(b.modelDir)) return bad2("modelDir must be an absolute path");
    if (b.runtimeDir !== void 0 && (typeof b.runtimeDir !== "string" || !path7.isAbsolute(b.runtimeDir))) return bad2("runtimeDir must be an absolute path (a folder whose node_modules holds onnxruntime-node)");
    if (b.modelFile !== void 0 && (typeof b.modelFile !== "string" || !b.modelFile.trim() || b.modelFile !== path7.basename(b.modelFile) || b.modelFile.includes("\\"))) return bad2("modelFile must be a file name inside modelDir, without a folder");
    if (b.threads !== void 0 && !isInt3(b.threads, 1, 64)) return bad2("threads must be a whole number between 1 and 64");
    if (b.maxTokens !== void 0 && !isInt3(b.maxTokens, 8, 512)) return bad2("maxTokens must be a whole number between 8 and 512");
    if (b.pooling !== void 0 && b.pooling !== "cls" && b.pooling !== "mean") return bad2('pooling must be "cls" or "mean"');
    if (b.precision !== void 0 && (typeof b.precision !== "string" || b.precision.length > 40)) return bad2("precision must be a label of at most 40 characters");
    ls = { modelDir: path7.resolve(b.modelDir), modelFile: b.modelFile ?? DEFAULT_MODEL_FILE, ...b.runtimeDir ? { runtimeDir: path7.resolve(b.runtimeDir) } : {}, threads: b.threads ?? DEFAULT_LOCAL_THREADS, maxTokens: b.maxTokens ?? DEFAULT_LOCAL_MAX_TOKENS, pooling: b.pooling ?? "cls", ...b.precision ? { precision: b.precision } : {} };
  }
  const isPrivate = local ? true : isPrivateEndpoint(b.baseUrl);
  if (!local && corpus.sensitive === true && !isPrivate) return { kind: "invalid", refusal: true, reason: `this library is marked sensitive: its passages and questions may only go to an embedding endpoint on this machine or a private network (${url.host} is not)` };
  const s = {
    provider: local ? "local" : gemini ? "gemini" : "openai-compatible",
    ...ls ? { local: ls } : {},
    rateLimitWaitMs: b.rateLimitWaitMs ?? DEFAULT_RATE_LIMIT_WAIT_MS,
    baseUrl: local ? "" : gemini && url.host === new URL(GEMINI_BASE_URL).host ? b.baseUrl.replace(/\/+$/, "").replace(/\/openai$/, "") : b.baseUrl.replace(/\/+$/, ""),
    host: local ? LOCAL_HOST : url.host,
    private: isPrivate,
    model,
    ...b.apiKeyEnv ? { apiKeyEnv: b.apiKeyEnv } : {},
    ...b.dimensions ? { dimensions: b.dimensions } : {},
    queryPrefix: b.queryPrefix ?? "",
    documentPrefix: b.documentPrefix ?? "",
    batch: b.batch ?? (local ? DEFAULT_LOCAL_BATCH : DEFAULT_BATCH),
    queryTimeoutMs: b.timeoutMs ?? (local ? DEFAULT_LOCAL_QUERY_TIMEOUT_MS : DEFAULT_QUERY_TIMEOUT_MS),
    indexTimeoutMs: b.timeoutMs ?? (local ? DEFAULT_LOCAL_INDEX_TIMEOUT_MS : DEFAULT_INDEX_TIMEOUT_MS),
    quantize: b.quantize ?? "int8",
    semanticMin: b.semanticMin ?? DEFAULT_SEMANTIC_MIN,
    engine,
    depth: b.depth ?? DEFAULT_NEURAL_DEPTH,
    wordsFloor: b.wordsFloor ?? DEFAULT_WORDS_FLOOR
  };
  return { kind: "on", s };
}
var EmbedError = class extends Error {
  constructor(state, message, status, fix) {
    super(message);
    this.state = state;
    this.status = status;
    this.fix = fix;
    this.name = "EmbedError";
  }
  /** 0.13.0: a rate limit handed back to `index`, which waits it out */
  rateLimited;
  /** 0.13.0, only with `rateLimited`: how long the endpoint asked to wait */
  retryAfterMs;
};
var redact = (msg, key) => {
  let m = msg;
  if (key && key.length >= 4) m = m.split(key).join("***");
  return m.replace(/Bearer\s+\S+/gi, "Bearer ***").slice(0, 160);
};
var isAbort = (e) => {
  const n3 = e?.name;
  return n3 === "TimeoutError" || n3 === "AbortError";
};
function retryAfterOf(header, body, now = Date.now()) {
  const h = header?.trim();
  if (h) {
    if (/^\d+(\.\d+)?$/.test(h)) return Math.round(Number(h) * 1e3);
    const at = Date.parse(h);
    if (Number.isFinite(at)) return Math.max(0, at - now);
  }
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
  return m ? Math.round(Number(m[1]) * 1e3) : void 0;
}
function requestOf(s, texts, o, key) {
  const headers = { "content-type": "application/json" };
  if (s.provider !== "gemini") {
    if (key) headers["authorization"] = `Bearer ${key}`;
    return { url: s.baseUrl + "/embeddings", headers, body: JSON.stringify({ model: s.model, input: texts, ...s.dimensions ? { dimensions: s.dimensions } : {} }) };
  }
  if (key) headers["x-goog-api-key"] = key;
  const taskType = o.task === "query" ? GEMINI_QUERY_TASK : GEMINI_DOCUMENT_TASK;
  const size = s.dimensions ? { outputDimensionality: s.dimensions } : {};
  const method = `${s.baseUrl}/models/${encodeURIComponent(s.model)}`;
  const content = (t) => ({ parts: [{ text: t.slice(0, GEMINI_MAX_TEXT_CHARS) }] });
  if (o.task === "query" && texts.length === 1) return { url: `${method}:embedContent`, headers, body: JSON.stringify({ content: content(texts[0]), taskType, ...size }), single: true };
  return { url: `${method}:batchEmbedContents`, headers, body: JSON.stringify({ requests: texts.map((t, i) => ({ model: `models/${s.model}`, content: content(t), taskType, ...o.task !== "query" && o.titles?.[i] ? { title: o.titles[i].slice(0, GEMINI_MAX_TITLE_CHARS) } : {}, ...size })) }) };
}
function fromGemini(json, single) {
  const j = json;
  const rows = single ? [j?.embedding] : j?.embeddings;
  return { data: Array.isArray(rows) ? rows.map((r) => ({ embedding: r?.values })) : void 0 };
}
async function embedTexts(s, texts, o) {
  if (s.provider === "local") return embedLocal(s, texts, o);
  const fetchFn = o.fetchFn ?? fetch;
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const retries = o.retries ?? 2;
  const backoff = o.backoffMs ?? 400;
  const key = s.apiKeyEnv ? o.env[s.apiKeyEnv] : void 0;
  const deadline = Date.now() + o.timeoutMs;
  const { url, headers, body, single } = requestOf(s, texts, o, key);
  for (let attempt = 0; ; attempt++) {
    const left = deadline - Date.now();
    if (left <= 0) throw new EmbedError("timeout", `the endpoint did not answer within ${Math.round(o.timeoutMs / 100) / 10} s`);
    let res;
    try {
      res = await fetchFn(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(left), headers, body });
    } catch (e) {
      if (isAbort(e)) throw new EmbedError("timeout", `the endpoint did not answer within ${Math.round(o.timeoutMs / 100) / 10} s`);
      const cause = e?.cause;
      const code = cause?.code ?? cause?.errors?.[0]?.code;
      throw new EmbedError("error", redact(`cannot reach the endpoint${code ? ` (${code})` : ""}`, key));
    }
    if (res.status === 429 || res.status >= 500) {
      let text2 = "";
      try {
        text2 = (await res.text()).slice(0, 2e4);
      } catch {
      }
      if (o.deferRateLimit) {
        const asked = retryAfterOf(res.headers.get("retry-after"), text2);
        if (res.status === 429 || res.status === 503 && asked !== void 0) {
          const e = new EmbedError("error", `HTTP ${res.status} from the endpoint${res.status === 429 ? " (rate limit)" : " (not available)"}`, res.status);
          e.rateLimited = true;
          if (asked !== void 0) e.retryAfterMs = asked;
          throw e;
        }
      }
      if (attempt >= retries) throw new EmbedError("error", `HTTP ${res.status} from the endpoint`, res.status);
      const ra = Number(res.headers.get("retry-after"));
      const wait = Math.min(5e3, Number.isFinite(ra) && ra > 0 ? ra * 1e3 : backoff * 2 ** attempt);
      if (wait >= deadline - Date.now()) throw new EmbedError("error", `HTTP ${res.status} from the endpoint`, res.status);
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      try {
        await res.arrayBuffer();
      } catch {
      }
      throw new EmbedError("error", res.status === 401 || res.status === 403 ? `HTTP ${res.status}: the endpoint refused the credentials (is the variable named in apiKeyEnv set?)` : `HTTP ${res.status} from the endpoint`, res.status);
    }
    let json;
    try {
      json = await res.json();
    } catch (e) {
      if (isAbort(e)) throw new EmbedError("timeout", `the endpoint did not answer within ${Math.round(o.timeoutMs / 100) / 10} s`);
      throw new EmbedError("error", "the endpoint answered with something that is not JSON");
    }
    return parseEmbeddings(s, s.provider === "gemini" ? fromGemini(json, single === true) : json, texts.length);
  }
}
async function embedLocal(s, texts, o) {
  const l = s.local;
  const em = getLocalEmbedder(l, o.local);
  let out;
  try {
    out = await em.embed(texts, { priority: o.priority ?? "index", pooling: l.pooling, maxTokens: l.maxTokens, batch: s.batch, timeoutMs: o.timeoutMs, ...o.local?.coldWaitMs !== void 0 ? { coldWaitMs: o.local.coldWaitMs } : {} });
  } catch (e) {
    throw toEmbedError(e);
  }
  const dim = out[0]?.length ?? 0;
  if (s.dimensions && dim !== s.dimensions) throw new EmbedError("error", `wrong dimension: ${s.dimensions} were asked for, the model returned ${dim}`);
  return out;
}
function toEmbedError(e) {
  if (e instanceof EmbedError) return e;
  if (e instanceof LocalEmbedError) return new EmbedError(e.kind === "timeout" ? "timeout" : "error", e.message, void 0, e.fix);
  return new EmbedError("error", String(e?.message ?? e).slice(0, 160));
}
function parseEmbeddings(s, json, want) {
  const data = json?.data;
  if (!Array.isArray(data) || data.length !== want) throw new EmbedError("error", `the endpoint returned ${Array.isArray(data) ? data.length : "no"} embeddings for ${want} inputs`);
  const rows = data.map((d, i) => ({ i: typeof d?.index === "number" ? d.index : i, e: d?.embedding }));
  rows.sort((a, b) => a.i - b.i);
  let dim = -1;
  const out = [];
  for (const r of rows) {
    if (!Array.isArray(r.e) || !r.e.length || !r.e.every((x) => typeof x === "number" && Number.isFinite(x))) throw new EmbedError("error", "the endpoint returned an embedding that is not a list of numbers");
    if (dim < 0) dim = r.e.length;
    else if (r.e.length !== dim) throw new EmbedError("error", "the endpoint returned embeddings of different lengths");
    out.push(l2normalize(r.e));
  }
  if (s.dimensions && dim !== s.dimensions) throw new EmbedError("error", `wrong dimension: ${s.dimensions} were asked for, the endpoint returned ${dim}`);
  return out;
}
async function embedQuery(s, query, o) {
  const [v] = await embedTexts(s, [s.queryPrefix + query], { env: o.env, timeoutMs: s.queryTimeoutMs, retries: 1, backoffMs: 150, priority: "query", task: "query", ...o.fetchFn ? { fetchFn: o.fetchFn } : {}, ...o.sleep ? { sleep: o.sleep } : {}, ...o.local ? { local: o.local } : {} });
  return v;
}

// src/sgrep.ts
import { execFileSync } from "node:child_process";
import fs6 from "node:fs";
import os3 from "node:os";
import path8 from "node:path";
var isExecutableFile = (c) => {
  try {
    if (c && fs6.statSync(c).isFile()) {
      fs6.accessSync(c, fs6.constants.X_OK);
      return true;
    }
  } catch {
  }
  return false;
};
function sgrepResolve(env = process.env, hint) {
  const home = env.CORTEX_HOME || env.HOME || os3.homedir();
  const list = [[hint?.path, hint?.from ?? "config"], [env.SGREP, "SGREP"], [path8.join(home, ".cortex", "bin", "sgrep"), "~/.cortex/bin"], [path8.join(home, ".local", "bin", "sgrep"), "~/.local/bin"], ["/usr/local/bin/sgrep", "/usr/local/bin"]];
  const configured = hint ? { path: hint.path, from: hint.from, usable: isExecutableFile(hint.path) } : void 0;
  for (const [c, source] of list) if (isExecutableFile(c)) return { binary: c, source, ...configured ? { configured } : {} };
  return { binary: null, ...configured ? { configured } : {} };
}
function sgrepBinary(env = process.env, hint) {
  return sgrepResolve(env, hint).binary;
}
function formatSgrep(r) {
  const who = (f) => f === "option" ? "the sgrepPath option" : "the configuration (semantic.sgrepPath)";
  const c = r.configured;
  const named = c ? `sgrep path ${c.path} (from ${who(c.from)})` : "sgrep";
  if (c?.usable) return `${named}: in use`;
  return `${named}: ${c ? "not found or not executable" : "not set"}${r.binary ? `; ${r.binary} is used instead (${r.source})` : "; no sgrep is installed, so word matching only"}`;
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
    file: path8.isAbsolute(r.path) ? r.path : path8.join(root, r.path),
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
  const n3 = Number(env["LIBRARIAN_SGREP_TIMEOUT_MS"]);
  return Number.isFinite(n3) && n3 > 0 ? Math.round(n3) : DEFAULT_SGREP_TIMEOUT_MS;
}
function sgrepSearch(query, root, k, cacheDir, env = process.env, hint) {
  const bin = sgrepBinary(env, hint);
  if (!bin) {
    record(root, { state: "absent", ms: 0, hits: 0, binary: null });
    return [];
  }
  const t0 = Date.now();
  try {
    fs6.mkdirSync(cacheDir, { recursive: true });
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

// src/vectors.ts
import crypto3 from "node:crypto";
import fs7 from "node:fs";
import path9 from "node:path";
var VECTORS_BIN = "vectors.bin";
var VECTORS_META = "vectors.meta.json";
var MAGIC = "LBV1";
var HEADER = 16;
var LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
var taskOf = (s) => s.provider === "gemini" ? { document: GEMINI_DOCUMENT_TASK, query: GEMINI_QUERY_TASK } : void 0;
var vectorDir = (storeDir, corpusId) => path9.dirname(indexPath(storeDir, corpusId));
function chunkKey(file, heading, text2) {
  return crypto3.createHash("sha1").update(file).update("\0").update(heading).update("\0").update(text2).digest("hex");
}
function keyFile(corpus, storeDir, file) {
  const bases = [[path9.join(vectorDir(storeDir, corpus.id), "mirror"), "mirror:"], ...(corpus.root ? [corpus.root] : []).concat(corpus.paths).map((r) => [r, ""])];
  for (const [base, tag] of bases) {
    const rel = path9.relative(base, file);
    if (rel && !rel.startsWith("..") && !path9.isAbsolute(rel)) return tag + rel.split(path9.sep).join("/");
  }
  return file;
}
var keysMemo = /* @__PURE__ */ new WeakMap();
function chunkKeys(corpus, storeDir, chunks) {
  const got = keysMemo.get(chunks);
  if (got) return got;
  const keys = chunks.map((c) => chunkKey(keyFile(corpus, storeDir, c.file), c.heading, c.text));
  keysMemo.set(chunks, keys);
  return keys;
}
var embedInput = (c, documentPrefix) => documentPrefix + (c.heading ? c.heading + "\n" : "") + c.text;
var memo2 = /* @__PURE__ */ new Map();
function forgetVectors(storeDir, corpusId) {
  memo2.delete(path9.join(vectorDir(storeDir, corpusId), VECTORS_META));
}
function readVectors(storeDir, corpusId) {
  const dir = vectorDir(storeDir, corpusId);
  const mf = path9.join(dir, VECTORS_META);
  const bf = path9.join(dir, VECTORS_BIN);
  let ms;
  let bs;
  try {
    ms = fs7.statSync(mf);
  } catch {
    memo2.delete(mf);
    return { state: "absent" };
  }
  try {
    bs = fs7.statSync(bf);
  } catch {
    return { state: "corrupt", reason: "vectors.meta.json exists but vectors.bin is missing" };
  }
  const sig = `${ms.mtimeMs}|${ms.ctimeMs}|${ms.size}|${bs.mtimeMs}|${bs.ctimeMs}|${bs.size}|${headerHex(bf)}`;
  const hit = memo2.get(mf);
  if (hit && hit.sig === sig) return hit.read;
  const read = load(mf, bf);
  memo2.set(mf, { sig, read });
  return read;
}
function headerHex(file) {
  try {
    const fd = fs7.openSync(file, "r");
    try {
      const b = Buffer.alloc(HEADER);
      const n3 = fs7.readSync(fd, b, 0, HEADER, 0);
      return b.toString("hex", 0, n3);
    } finally {
      fs7.closeSync(fd);
    }
  } catch {
    return "";
  }
}
function load(mf, bf) {
  const bad2 = (reason) => ({ state: "corrupt", reason });
  if (!LITTLE_ENDIAN) return bad2("stored vectors are little-endian and this machine is not");
  let meta;
  try {
    meta = JSON.parse(fs7.readFileSync(mf, "utf8"));
  } catch {
    return bad2("vectors.meta.json is not readable JSON");
  }
  if (!meta || meta.version !== 1 || typeof meta.model !== "string" || !Number.isInteger(meta.dim) || meta.dim < 1 || meta.quantize !== "int8" && meta.quantize !== "float32" || !Array.isArray(meta.keys) || meta.keys.length !== meta.count || typeof meta.buildId !== "string" || !meta.prefixes) return bad2("vectors.meta.json is not a version 1 vector file");
  let buf;
  try {
    buf = fs7.readFileSync(bf);
  } catch {
    return bad2("vectors.bin is not readable");
  }
  const bytes = meta.quantize === "int8" ? 1 : 4;
  if (buf.length !== HEADER + meta.count * meta.dim * bytes) return bad2("vectors.bin does not have the size vectors.meta.json describes");
  if (buf.toString("latin1", 0, 4) !== MAGIC || buf[4] !== (meta.quantize === "int8" ? 1 : 0) || buf.subarray(8, 16).toString("hex") !== meta.buildId) return bad2("vectors.bin and vectors.meta.json do not belong together (an interrupted write)");
  const ab = new ArrayBuffer(buf.length - HEADER);
  new Uint8Array(ab).set(buf.subarray(HEADER));
  const dim = meta.dim;
  const rowOf = /* @__PURE__ */ new Map();
  meta.keys.forEach((k, i) => rowOf.set(k, i));
  const i8 = meta.quantize === "int8" ? new Int8Array(ab) : null;
  const f32 = meta.quantize === "float32" ? new Float32Array(ab) : null;
  const u8 = new Uint8Array(ab);
  const dot = (q, row) => {
    const off = row * dim;
    let s = 0;
    if (i8) {
      for (let i = 0; i < dim; i++) s += q[i] * i8[off + i];
      return s / 127;
    }
    for (let i = 0; i < dim; i++) s += q[i] * f32[off + i];
    return s;
  };
  return { state: "ok", set: { meta, dim, count: meta.count, quantize: meta.quantize, rowOf, dot, raw: (row) => u8.subarray(row * dim * bytes, (row + 1) * dim * bytes) } };
}
function quantizeInt8(v) {
  const out = new Int8Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = Math.max(-127, Math.min(127, Math.round(v[i] * 127)));
  return new Uint8Array(out.buffer);
}
function float32Bytes(v) {
  const out = new Uint8Array(v.length * 4);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < v.length; i++) dv.setFloat32(i * 4, v[i], true);
  return out;
}
var encodeRow = (v, quantize) => quantize === "int8" ? quantizeInt8(v) : float32Bytes(v);
function writeVectors(storeDir, corpusId, rows, info) {
  const dir = vectorDir(storeDir, corpusId);
  fs7.mkdirSync(dir, { recursive: true, mode: 448 });
  const bytes = info.quantize === "int8" ? 1 : 4;
  const rowBytes = info.dim * bytes;
  const buildId = crypto3.randomBytes(8).toString("hex");
  const buf = Buffer.alloc(HEADER + rows.length * rowBytes);
  buf.write(MAGIC, 0, "latin1");
  buf[4] = info.quantize === "int8" ? 1 : 0;
  Buffer.from(buildId, "hex").copy(buf, 8);
  rows.forEach((r, i) => {
    if (r.raw.length !== rowBytes) throw new Error("vector row has the wrong length");
    buf.set(r.raw, HEADER + i * rowBytes);
  });
  const e = info.embedder;
  const meta = {
    version: 1,
    model: info.model,
    endpointHost: info.endpointHost,
    dim: info.dim,
    quantize: info.quantize,
    count: rows.length,
    keys: rows.map((r) => r.key),
    prefixes: info.prefixes,
    builtAt: (/* @__PURE__ */ new Date()).toISOString(),
    buildId,
    ...info.task ? { provider: "gemini", task: info.task } : {},
    ...e ? { provider: "local", runtime: e.runtime, modelFile: e.modelFile, modelSha256: e.modelSha256, tokenizerSha256: e.tokenizerSha256, pooling: e.pooling, maxTokens: e.maxTokens, ...e.precision ? { precision: e.precision } : {} } : {},
    ...info.adoptedFrom ? { adoptedFrom: info.adoptedFrom } : {}
  };
  putFile(dir, VECTORS_BIN, buf);
  putFile(dir, VECTORS_META, JSON.stringify(meta));
  forgetVectors(storeDir, corpusId);
  return meta;
}
function putFile(dir, name2, data) {
  const file = path9.join(dir, name2);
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
function rewriteMeta(storeDir, corpusId, change) {
  const rd = readVectors(storeDir, corpusId);
  if (rd.state !== "ok") return null;
  const next = change({ ...rd.set.meta });
  if (next.buildId !== rd.set.meta.buildId || next.count !== rd.set.meta.count || next.dim !== rd.set.meta.dim || next.quantize !== rd.set.meta.quantize || next.keys.length !== rd.set.meta.keys.length) throw new Error("the meta rewrite may not change the rows");
  putFile(vectorDir(storeDir, corpusId), VECTORS_META, JSON.stringify(next));
  forgetVectors(storeDir, corpusId);
  return next;
}
var name = (runtime) => runtime.split("@")[0] ?? runtime;
var short = (h) => h.slice(0, 12);
function localIdentityMismatch(meta, s, found) {
  const l = s.local;
  if (!l) return null;
  if (meta.pooling !== void 0 && meta.pooling !== l.pooling) return `pooling changed (${meta.pooling} -> ${l.pooling})`;
  if (meta.maxTokens !== void 0 && meta.maxTokens !== l.maxTokens) return `the longest text changed (${meta.maxTokens} -> ${l.maxTokens} tokens)`;
  if (meta.precision !== void 0 && l.precision !== void 0 && meta.precision !== l.precision) return `the precision label changed (${meta.precision} -> ${l.precision})`;
  if (found?.modelSha256 && meta.modelSha256 && found.modelSha256 !== meta.modelSha256) return `the model file changed (sha256 ${short(meta.modelSha256)} -> ${short(found.modelSha256)})`;
  if (found?.tokenizerSha256 && meta.tokenizerSha256 && found.tokenizerSha256 !== meta.tokenizerSha256) return `the tokenizer file changed (sha256 ${short(meta.tokenizerSha256)} -> ${short(found.tokenizerSha256)})`;
  if (found?.runtime && meta.runtime && name(found.runtime) !== name(meta.runtime)) return `the runtime changed (${name(meta.runtime)} -> ${name(found.runtime)})`;
  return null;
}
var providerOf = (m) => m.provider ?? "openai-compatible";
var settingsProvider = (s) => s.provider ?? "openai-compatible";
function taskMismatch(meta, s) {
  const was = meta.task?.document;
  const now = taskOf(s);
  if (was === now?.document) return null;
  if (now) return `the passages were embedded ${was ? `as ${was}` : "without a task type"} and provider "gemini" embeds questions as ${now.query}: the two do not match`;
  return `the passages were embedded as ${was} (provider "gemini") and these settings embed questions without a task type: the two do not match`;
}
function vectorCompat(meta, s, found) {
  if (meta.model !== s.model) return `the model changed (${meta.model} -> ${s.model})`;
  if (s.dimensions && meta.dim !== s.dimensions) return `the dimension changed (${meta.dim} -> ${s.dimensions})`;
  if ((meta.prefixes?.document ?? "") !== s.documentPrefix) return "the document prefix changed";
  const was = providerOf(meta);
  const now = settingsProvider(s);
  if (now === "local" && was !== "local") return `these vectors were built through an embedding service (${meta.endpointHost}), not by the built-in embedder`;
  if (now !== "local" && was === "local") return "these vectors were built by the built-in embedder, and the settings now name an endpoint";
  if (now === "local") {
    const m = localIdentityMismatch(meta, s, found);
    if (m) return m;
  } else {
    const m = taskMismatch(meta, s);
    if (m) return m;
  }
  if (meta.endpointHost !== s.host) return `the endpoint changed (${meta.endpointHost} -> ${s.host})`;
  return null;
}
function vectorReusable(meta, s, found) {
  return meta.model === s.model && (!s.dimensions || meta.dim === s.dimensions) && (meta.prefixes?.document ?? "") === s.documentPrefix && meta.quantize === s.quantize && meta.task?.document === taskOf(s)?.document && providerOf(meta) === settingsProvider(s) && (settingsProvider(s) !== "local" || localIdentityMismatch(meta, s, found) === null);
}
var alignMemo = /* @__PURE__ */ new WeakMap();
function alignChunks(set, corpus, storeDir, chunks) {
  const per = alignMemo.get(chunks) ?? alignMemo.set(chunks, /* @__PURE__ */ new WeakMap()).get(chunks);
  const got = per.get(set);
  if (got) return got;
  const keys = chunkKeys(corpus, storeDir, chunks);
  const rows = new Int32Array(chunks.length);
  let embedded = 0;
  for (let i = 0; i < keys.length; i++) {
    const r = set.rowOf.get(keys[i]);
    rows[i] = r === void 0 ? -1 : r;
    if (r !== void 0) embedded++;
  }
  const al = { rows, embedded, total: chunks.length };
  per.set(set, al);
  return al;
}
function topK(set, q, al, k, min, allow) {
  const best = [];
  for (let i = 0; i < al.rows.length; i++) {
    const r = al.rows[i];
    if (r < 0) continue;
    if (allow && !allow(i)) continue;
    const score = set.dot(q, r);
    if (score < min) continue;
    if (best.length >= k && score <= best[best.length - 1].score) continue;
    let j = best.length;
    while (j > 0 && best[j - 1].score < score) j--;
    best.splice(j, 0, { index: i, score });
    if (best.length > k) best.pop();
  }
  return best;
}

// src/embed/localStatus.ts
var telemetryState = () => runtimeTelemetryRefusal() ? "refused" : "off";
function localFacts(s, meta, o = {}) {
  const l = s.local;
  const mf = modelFacts(l.modelDir, l.modelFile);
  const cwd = o.cwd ?? o.local?.cwd ?? process.cwd();
  const rt = locateRuntime({ ...l.runtimeDir ? { runtimeDir: l.runtimeDir } : {}, cwd, ...o.local?.runtimeFrom ? { runtimeFrom: o.local.runtimeFrom } : {} });
  const em = getLocalEmbedder(l, { ...o.local, cwd });
  const st = em.state();
  const info = st.info;
  return {
    provider: "local",
    modelDir: l.modelDir,
    modelDirFound: mf.dirExists,
    modelFile: l.modelFile,
    modelFileFound: mf.model.exists,
    ...mf.model.bytes !== void 0 ? { modelBytes: mf.model.bytes } : {},
    tokenizerFound: mf.tokenizer.exists,
    ...mf.tokenizer.bytes !== void 0 ? { tokenizerBytes: mf.tokenizer.bytes } : {},
    runtime: o.local?.backend || o.local?.backendModule ? { found: true, version: "stand-in", via: "a runtime given by the host", looked: [] } : rt.found ? { found: true, path: rt.packageDir, version: rt.version, via: rt.via === "runtimeDir" ? "runtimeDir" : rt.via === "install" ? "the librarian's own install" : "the current project", looked: rt.looked } : { found: false, looked: rt.looked },
    ...o.local?.backend || o.local?.backendModule ? {} : { runtimeTelemetry: telemetryState() },
    ...l.runtimeDir ? { runtimeDir: l.runtimeDir } : {},
    threads: l.threads,
    batch: s.batch,
    maxTokens: l.maxTokens,
    pooling: l.pooling,
    ...meta ? { recorded: { provider: meta.provider ?? "openai-compatible", ...meta.runtime ? { runtime: meta.runtime } : {}, ...meta.modelFile ? { modelFile: meta.modelFile } : {}, ...meta.modelSha256 ? { modelSha256: meta.modelSha256 } : {}, ...meta.tokenizerSha256 ? { tokenizerSha256: meta.tokenizerSha256 } : {}, ...meta.pooling ? { pooling: meta.pooling } : {}, ...meta.maxTokens !== void 0 ? { maxTokens: meta.maxTokens } : {}, ...meta.precision ? { precision: meta.precision } : {}, endpointHost: meta.endpointHost } } : {},
    ...info ? { found: { runtime: info.runtime, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256 }, loaded: { loadMs: info.loadMs, hashMs: info.hashMs, loadedAt: info.loadedAt, thread: st.thread, rssMb: Math.round(process.memoryUsage().rss / 1048576) } } : {},
    ...st.loading ? { loading: { ms: st.loadingMs ?? 0 } } : {}
  };
}
function localProblem(f, block = "embedding") {
  const mf = { modelDir: f.modelDir, dirExists: f.modelDirFound, model: { path: `${f.modelDir}/${f.modelFile}`, exists: f.modelFileFound }, tokenizer: { path: `${f.modelDir}/tokenizer.json`, exists: f.tokenizerFound } };
  const bad2 = modelProblem(mf);
  if (bad2) return { reason: bad2.message, fix: bad2.fix ?? "", kind: bad2.kind };
  if (!f.runtime.found) return { reason: `the ONNX runtime (${RUNTIME_PACKAGE}) was not found; looked in: ${f.runtime.looked.join("; ")}`, fix: `run ${runtimeInstallLine(f.runtimeDir)}${f.runtimeDir ? "" : ` in the folder of your application, or set ${block}.runtimeDir`}`, kind: "runtime" };
  if (f.runtimeTelemetry === "refused") {
    const r = runtimeTelemetryRefusal();
    return { reason: r?.message ?? `the ONNX runtime is not loaded: its usage telemetry cannot be switched off from this thread`, fix: RUNTIME_TELEMETRY_FIX, kind: "runtime" };
  }
  return null;
}

// src/embed/identity.ts
function embedderIdentityOf(s, info) {
  const l = s.local;
  return { runtime: info.runtime, modelFile: info.modelFile, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256, pooling: l.pooling, maxTokens: l.maxTokens, ...l.precision ? { precision: l.precision } : {} };
}

// src/embedTitle.ts
import fs8 from "node:fs";
import path10 from "node:path";
function frontMatterTitle(file) {
  if (!isMarkdownExt(path10.extname(file).toLowerCase())) return void 0;
  let lines;
  try {
    lines = fs8.readFileSync(file, "utf8").split(/\r?\n/);
  } catch {
    return void 0;
  }
  for (const l of lines.slice(1, frontMatterLines(lines))) {
    const m = /^title[ \t]*:[ \t]*(.*?)[ \t]*$/i.exec(l);
    if (!m) continue;
    const v = m[1].replace(/^(["'])(.*)\1$/, "$2").trim();
    return v && !/^[|>][+-]?$/.test(v) ? v : void 0;
  }
  return void 0;
}
function firstMarkdownHeading(file) {
  if (!isMarkdownExt(path10.extname(file).toLowerCase())) return void 0;
  let lines;
  try {
    lines = fs8.readFileSync(file, "utf8").split(/\r?\n/);
  } catch {
    return void 0;
  }
  let fence = null;
  for (const l of markdownLines(lines)) {
    if (l === null) continue;
    if (fence !== null) {
      if (l.trim().startsWith(fence) && /^(`+|~+)$/.test(l.trim())) fence = null;
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(l);
    if (open) {
      fence = open[1];
      continue;
    }
    const h = /^#[ \t]+(.*)$/.exec(l);
    if (h) {
      const t = plainHeading(h[1]);
      if (t) return t;
    }
  }
  return void 0;
}
function plainHeading(h) {
  return h.replace(/[ \t]+#+[ \t]*$/, "").replace(/<\/?[a-z][^<>]*>/gi, "").replace(/\{#[^{}]*\}/g, "").replace(/!?\[([^\[\]]*)\]\([^()]*\)/g, "$1").replace(/\*\*|`/g, "").replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|$)/g, "$1$2").replace(/\s+/g, " ").trim();
}
var UUID_TAIL = /(?:[ \t._-]+|[ \t]*[(\[])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[)\]]?$/i;
var HEX_TAIL = /(?:[ \t._-]+|[ \t]*[(\[])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,}[)\]]?$/i;
function titleFromName(file) {
  const stem = path10.basename(file, path10.extname(file));
  const cut2 = (UUID_TAIL.test(stem) ? stem.replace(UUID_TAIL, "") : stem.replace(HEX_TAIL, "")).trim();
  return cut2 || stem;
}
function documentTitles(storeDir, corpusId, chunks = []) {
  const docs = metaView(storeDir, corpusId)?.docs;
  const seen = /* @__PURE__ */ new Map();
  const headings = /* @__PURE__ */ new Map();
  for (const c of chunks) {
    const file = c.loc?.src ?? c.file;
    if (headings.has(file) || c.loc?.sheet !== void 0) continue;
    const h = plainHeading(c.loc?.headingPath?.[0] ?? c.heading.split(" \u203A ")[0] ?? "");
    if (h) headings.set(file, h);
  }
  return (c) => {
    const file = c.loc?.src ?? c.file;
    let t = seen.get(file);
    if (t === void 0) {
      t = docs?.get(file)?.title?.trim() || frontMatterTitle(file) || firstMarkdownHeading(file) || headings.get(file) || titleFromName(file);
      seen.set(file, t);
    }
    return t;
  };
}

// src/neural.ts
var health2 = /* @__PURE__ */ new Map();
var MAX_LIBS = 50;
function record2(id, o) {
  const full = { ...o, at: (/* @__PURE__ */ new Date()).toISOString() };
  health2.delete(id);
  health2.set(id, full);
  while (health2.size > MAX_LIBS) {
    const oldest = health2.keys().next().value;
    if (oldest === void 0) break;
    health2.delete(oldest);
  }
  return full;
}
function neuralHealth() {
  return Object.fromEntries([...health2].map(([k, v]) => [k, { ...v }]));
}
function resetNeuralHealth() {
  health2.clear();
}
async function neuralHits(corpus, s, query, chunks, store, env, ctx, depth, allow) {
  const t0 = Date.now();
  const done = (state, hits, extra = {}) => record2(corpus.id, { state, ms: Date.now() - t0, hits, ...extra });
  const rd = readVectors(store, corpus.id);
  if (rd.state === "absent") return { hits: [], outcome: done("absent", 0, { message: "no vectors are built for this library yet" }) };
  if (rd.state === "corrupt") return { hits: [], outcome: done("reindex", 0, { message: rd.reason }) };
  const set = rd.set;
  const why = vectorCompat(set.meta, s);
  if (why) return { hits: [], outcome: done("reindex", 0, { message: why, ...s.provider === "local" ? { provider: "local", fix: reindexFix(corpus.id, why) } : {} }) };
  const al = alignChunks(set, corpus, store, chunks);
  if (al.embedded === 0) return { hits: [], outcome: done("absent", 0, { message: "no stored vector matches a current passage" }) };
  const local = s.provider === "local";
  const mark = local ? { provider: "local" } : {};
  const id = `${s.provider ?? ""}|${s.baseUrl}|${s.model}|${s.dimensions ?? ""}|${s.queryPrefix}|${local ? `${s.local.modelDir}|${s.local.modelFile}|${s.local.pooling}|${s.local.maxTokens}|` : ""}${query}`;
  const p = ctx.queries.get(id) ?? (() => {
    const q = embedQuery(s, query, { env, ...ctx.fetchFn ? { fetchFn: ctx.fetchFn } : {}, ...ctx.sleep ? { sleep: ctx.sleep } : {}, ...ctx.local ? { local: ctx.local } : {} });
    q.catch(() => void 0);
    ctx.queries.set(id, q);
    return q;
  })();
  let qv;
  try {
    qv = await p;
  } catch (e) {
    const ee = e;
    return { hits: [], outcome: done(ee.state === "timeout" ? "timeout" : "error", 0, { ...mark, message: ee instanceof EmbedError ? ee.message : local ? "the local embedder failed" : "the endpoint failed", ...ee instanceof EmbedError && ee.fix ? { fix: ee.fix } : {} }) };
  }
  if (local) {
    const why2 = vectorCompat(set.meta, s, foundOf(s, ctx.local));
    if (why2) return { hits: [], outcome: done("reindex", 0, { ...mark, message: why2, fix: reindexFix(corpus.id, why2) }) };
  }
  if (qv.length !== set.dim) return { hits: [], outcome: done("reindex", 0, { ...mark, message: `wrong dimension: the ${local ? "model" : "endpoint"} returned ${qv.length} numbers and the stored vectors have ${set.dim}` }) };
  const all = topK(set, qv, al, depth, -1, allow ? (i) => allow(chunks[i]) : void 0);
  const cleared = all.filter((t) => t.score >= s.semanticMin).length;
  const top = cleared ? all : [];
  return { hits: top.map((t) => ({ chunk: chunks[t.index], score: Math.round(t.score * 1e4) / 1e4, ...t.score < s.semanticMin ? { fill: true } : {} })), outcome: done("ok", cleared, { missing: al.total - al.embedded, total: al.total }) };
}
function foundOf(s, local) {
  if (s.provider !== "local" || !s.local) return void 0;
  const info = getLocalEmbedder(s.local, local).loadedInfo;
  return info ? { runtime: info.runtime, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256 } : void 0;
}
function reindexFix(id, why) {
  return /built through an embedding service/.test(why) ? `run nexus-librarian index ${id} --verify-adopt to keep them if the built-in embedder reproduces them, otherwise nexus-librarian index ${id} --force` : `run nexus-librarian index ${id}${/changed/.test(why) ? " --force" : ""}`;
}
function neuralNote(id, o, fallback) {
  if (o.state === "ok") return o.missing ? `${o.missing} of ${o.total} passages of ${id} have no embedding yet and are found by words only (run nexus-librarian index ${id}).` : null;
  const fix = o.fix ? ` Fix: ${o.fix}.` : "";
  const why = o.state === "timeout" ? o.message : o.state === "absent" ? `${o.message ?? "no vectors"} (run nexus-librarian index ${id})` : o.state === "reindex" ? `the stored vectors cannot be used (${o.message}); ${o.fix ?? `run nexus-librarian index ${id}`}` : `${o.provider === "local" ? "the built-in embedder could not run" : "the endpoint failed"}: ${o.message}`;
  return `Neural embeddings were not used for ${id}: ${why}; ${fallback}.${o.state === "error" ? fix : ""}`;
}
var fallbackLabel = (engine, env, hint) => engine !== "embedding" && sgrepBinary(env, hint) ? "semantic matching used sgrep" : "results use word matching only";
function neuralReport(cfg, corpus, store, env, chunks, local) {
  const engine = engineOf(cfg, corpus);
  const r = resolveEmbedding(cfg, corpus, env);
  const base = { engine, embedded: 0, total: chunks.length };
  if (r.kind === "none") return { ...base, state: "none" };
  if (r.kind === "off") return { ...base, state: "off", reason: r.reason };
  if (r.kind === "invalid") return { ...base, state: "invalid", reason: r.reason };
  const s = r.s;
  const task = taskOf(s);
  const id = { model: s.model, host: s.host, ...task ? { task } : {}, ...s.apiKeyEnv ? { keySet: !!env[s.apiKeyEnv] } : {} };
  const rd = readVectors(store, corpus.id);
  if (s.provider === "local") return localReport(corpus, s, { ...base, ...id }, rd, store, chunks, local);
  if (rd.state === "absent") return { ...base, ...id, state: "absent", reason: "no vectors are built yet" };
  if (rd.state === "corrupt") return { ...base, ...id, state: "reindex", reason: rd.reason };
  const meta = rd.set.meta;
  const why = vectorCompat(meta, s);
  const shown2 = { ...base, ...id, dim: meta.dim, quantize: meta.quantize };
  if (why) return { ...shown2, state: "reindex", reason: why };
  const al = alignChunks(rd.set, corpus, store, chunks);
  if (chunks.length && al.embedded === 0) return { ...shown2, state: "absent", reason: "no stored vector matches a current passage" };
  return { ...shown2, embedded: al.embedded, state: al.embedded < al.total ? "stale" : "ready" };
}
function localReport(corpus, s, base, rd, store, chunks, local) {
  const meta = rd.state === "ok" ? rd.set.meta : void 0;
  const facts = localFacts(s, meta, { ...local ? { local } : {} });
  const mk = { provider: "local", local: facts };
  const shown2 = { ...base, ...mk, ...meta ? { dim: meta.dim, quantize: meta.quantize } : {} };
  const bad2 = localProblem(facts);
  if (bad2) return { ...shown2, state: "error", reason: bad2.reason, fix: bad2.fix };
  if (rd.state === "absent") return { ...shown2, state: "absent", reason: "no vectors are built yet", fix: `run nexus-librarian index ${corpus.id}` };
  if (rd.state === "corrupt") return { ...shown2, state: "reindex", reason: rd.reason, fix: `run nexus-librarian index ${corpus.id} --force` };
  const why = vectorCompat(rd.set.meta, s, facts.found);
  if (why) return { ...shown2, state: "reindex", reason: why, fix: reindexFix(corpus.id, why) };
  const al = alignChunks(rd.set, corpus, store, chunks);
  if (chunks.length && al.embedded === 0) return { ...shown2, state: "absent", reason: "no stored vector matches a current passage", fix: `run nexus-librarian index ${corpus.id}` };
  return { ...shown2, embedded: al.embedded, state: al.embedded < al.total ? "stale" : "ready", ...al.embedded < al.total ? { fix: `run nexus-librarian index ${corpus.id}` } : {} };
}
async function probeNeural(cfg, corpus, env, report, probeQuery, o = {}) {
  if (report.state !== "ready" && report.state !== "stale") return report;
  const r = resolveEmbedding(cfg, corpus, env);
  if (r.kind !== "on") return report;
  const t0 = Date.now();
  if (r.s.provider === "local") return probeLocal(corpus.id, r.s, report, probeQuery, o.local, t0);
  try {
    const v = await embedQuery(r.s, probeQuery, { env, ...o.fetchFn ? { fetchFn: o.fetchFn } : {}, ...o.sleep ? { sleep: o.sleep } : {} });
    const ms = Date.now() - t0;
    if (report.dim !== void 0 && v.length !== report.dim) return { ...report, state: "reindex", reason: `wrong dimension: the endpoint returned ${v.length} numbers and the stored vectors have ${report.dim}`, probe: { state: "error", ms, message: "wrong dimension" } };
    return { ...report, state: report.state === "stale" ? "stale" : "ok", probe: { state: "ok", ms } };
  } catch (e) {
    const ee = e;
    const timeout = ee instanceof EmbedError && ee.state === "timeout";
    return { ...report, state: timeout ? "timeout" : "error", probe: { state: timeout ? "timeout" : "error", ms: Date.now() - t0, message: ee instanceof EmbedError ? ee.message : "the endpoint failed" } };
  }
}
async function probeLocal(id, s, report, probeQuery, local, t0) {
  const em = getLocalEmbedder(s.local, local);
  try {
    await em.prepare({ retry: true, timeoutMs: DEFAULT_LOAD_TIMEOUT_MS, ...coldWaitOf(local) });
    const facts = localFacts(s, void 0, { ...local ? { local } : {} });
    const rec = report.local?.recorded;
    const found = foundOf(s, local);
    const why = rec ? localIdentityMismatch({ ...rec.pooling ? { pooling: rec.pooling } : {}, ...rec.maxTokens !== void 0 ? { maxTokens: rec.maxTokens } : {}, ...rec.precision ? { precision: rec.precision } : {}, ...rec.modelSha256 ? { modelSha256: rec.modelSha256 } : {}, ...rec.tokenizerSha256 ? { tokenizerSha256: rec.tokenizerSha256 } : {}, ...rec.runtime ? { runtime: rec.runtime } : {} }, s, found) : null;
    const withFacts = { ...report, local: { ...facts, ...report.local?.recorded ? { recorded: report.local.recorded } : {} } };
    if (why) return { ...withFacts, state: "reindex", reason: why, fix: reindexFix(id, why), probe: { state: "error", ms: Date.now() - t0, message: why } };
    const t1 = Date.now();
    const v = await embedQuery(s, probeQuery, { env: {}, ...local ? { local } : {} });
    const ms = Date.now() - t1;
    if (report.dim !== void 0 && v.length !== report.dim) return { ...withFacts, state: "reindex", reason: `wrong dimension: the model returned ${v.length} numbers and the stored vectors have ${report.dim}`, probe: { state: "error", ms, message: "wrong dimension" } };
    return { ...withFacts, state: report.state === "stale" ? "stale" : "ok", probe: { state: "ok", ms } };
  } catch (e) {
    const ee = toEmbedError(e);
    const timeout = ee.state === "timeout";
    return { ...report, state: timeout ? "timeout" : "error", reason: ee.message, ...ee.fix ? { fix: ee.fix } : {}, probe: { state: timeout ? "timeout" : "error", ms: Date.now() - t0, message: ee.message } };
  }
}
var RATE_LIMIT_FIRST_WAIT_MS = 2e3;
var RATE_LIMIT_MAX_BACKOFF_MS = 6e4;
var rateLimitLine = (w) => `  embedding: HTTP ${w.status} from the endpoint, waiting ${secondsOf(w.waitMs)} (${secondsOf(w.waitedMs)} of ${secondsOf(w.limitMs)} waited so far); ${w.done} of ${w.total} passages done`;
var secondsOf = (ms) => `${Math.round(ms / 100) / 10} s`;
var num = (n3) => n3.toLocaleString("en-US");
async function embedIndex(corpus, cfg, store, env, o = {}) {
  const t0 = Date.now();
  const id = corpus.id;
  const out = (r2) => ({ corpus: id, total: 0, reused: 0, embedded: 0, lines: [], exitCode: 0, ...r2, ms: Date.now() - t0 });
  const r = resolveEmbedding(cfg, corpus, env);
  if (r.kind === "none") return out({ state: "none" });
  if (r.kind === "off") return out({ state: "off", lines: [`${id}: neural embeddings not built (${r.reason})`] });
  if (r.kind === "invalid") return out({ state: "invalid", exitCode: 3, lines: [`${id}: neural embeddings not built: ${r.reason}.${r.refusal ? " --yes does not change this." : ""}`] });
  const s = r.s;
  const isLocal = s.provider === "local";
  let found;
  let ident;
  if (isLocal && !o.dryRun) {
    try {
      const info2 = await getLocalEmbedder(s.local, o.local).prepare({ retry: true, timeoutMs: DEFAULT_LOAD_TIMEOUT_MS, ...coldWaitOf(o.local) });
      found = { runtime: info2.runtime, modelSha256: info2.modelSha256, tokenizerSha256: info2.tokenizerSha256 };
      ident = embedderIdentityOf(s, info2);
    } catch (e) {
      const ee = toEmbedError(e);
      return out({ state: "failed", exitCode: 1, lines: [`${id}: neural embeddings not built: ${ee.message}.`, ...ee.fix ? [`  Fix: ${ee.fix}.`] : []] });
    }
  } else if (isLocal) found = foundOf(s, o.local);
  const idx = buildIndex(corpus, store);
  const keys = chunkKeys(corpus, store, idx.chunks);
  const titleOf = s.provider === "gemini" ? documentTitles(store, id, idx.chunks) : void 0;
  const titles = /* @__PURE__ */ new Map();
  const entries = /* @__PURE__ */ new Map();
  idx.chunks.forEach((c, i) => {
    if (!entries.has(keys[i])) {
      entries.set(keys[i], embedInput(c, s.documentPrefix));
      if (titleOf) titles.set(keys[i], titleOf(c));
    }
  });
  const prior = readVectors(store, id);
  const keep = /* @__PURE__ */ new Map();
  let priorMeta = null;
  if (prior.state === "ok" && !o.force && vectorReusable(prior.set.meta, s, found)) {
    priorMeta = prior.set.meta;
    for (const k of entries.keys()) {
      const row = prior.set.rowOf.get(k);
      if (row !== void 0) keep.set(k, prior.set.raw(row).slice());
    }
  }
  const todo = [...entries].filter(([k]) => !keep.has(k));
  const chars = todo.reduce((n3, [, t]) => n3 + t.length, 0);
  const estimate = { passages: todo.length, chars, tokens: Math.ceil(chars / 4) };
  const rows = () => [...entries.keys()].filter((k) => keep.has(k)).map((k) => ({ key: k, raw: keep.get(k) }));
  const info = (dim2) => ({ model: s.model, endpointHost: s.host, dim: dim2, quantize: s.quantize, prefixes: { query: s.queryPrefix, document: s.documentPrefix }, ...taskOf(s) ? { task: taskOf(s) } : {}, ...ident ? { embedder: ident } : {} });
  const where = isLocal ? "the built-in embedder (nothing leaves this machine)" : s.private ? s.host : `${s.host}, which is outside this machine and private networks`;
  if (priorMeta && priorMeta.endpointHost !== s.host && !s.private && !o.yes) {
    if (o.dryRun) return out({ state: "dry-run", total: entries.size, reused: keep.size, estimate, lines: [`${id}: the embedding endpoint would change from ${priorMeta.endpointHost} to ${s.host}, which is outside this machine and private networks: questions would be sent there. Nothing was changed. A run without --dry-run needs --yes.`] });
    return out({ state: "refused", exitCode: 3, total: entries.size, reused: keep.size, estimate, lines: [`${id}: the embedding endpoint changed from ${priorMeta.endpointHost} to ${s.host}, which is outside this machine and private networks: questions would be sent there. Nothing was changed. If you agree, run again with --yes.`] });
  }
  if (!todo.length) {
    if (!o.dryRun && priorMeta && (priorMeta.count !== keep.size || priorMeta.endpointHost !== s.host || priorMeta.prefixes.query !== s.queryPrefix)) writeVectors(store, id, rows(), info(priorMeta.dim));
    const meta = readVectors(store, id);
    const dim2 = meta.state === "ok" ? meta.set.dim : 0;
    return out({ state: "up-to-date", total: entries.size, reused: keep.size, lines: [entries.size ? `${id}: neural embeddings up to date (${num(entries.size)} passages${dim2 ? `, ${s.model}, ${dim2}-d, ${s.quantize}` : ""})` : `${id}: no passages to embed`] });
  }
  const est = `${num(todo.length)} of ${num(entries.size)} passages (${num(keep.size)} reused): about ${num(chars)} characters, roughly ${num(estimate.tokens)} tokens, to ${where}`;
  if (o.dryRun) return out({ state: "dry-run", total: entries.size, reused: keep.size, estimate, lines: [`${id}: would embed ${est}. Nothing was sent.`] });
  if (!s.private && !o.yes) return out({ state: "refused", exitCode: 3, total: entries.size, reused: keep.size, estimate, lines: [`${id}: not embedded. It would send ${est}.`, `  Nothing was sent. If you agree, run again with --yes (nexus-librarian index ${id} --yes), or point embedding.baseUrl at a server on this machine or a private network.`] });
  const flushEvery = Math.max(1, o.flushEvery ?? 10);
  let dim = keep.size && priorMeta ? priorMeta.dim : 0;
  let batches = 0;
  let done = 0;
  const flush = () => {
    if (dim) writeVectors(store, id, rows(), info(dim));
  };
  const limitMs = isLocal ? 0 : s.rateLimitWaitMs ?? DEFAULT_RATE_LIMIT_WAIT_MS;
  let waited = 0;
  const sleep = o.sleep ?? ((ms) => new Promise((res) => setTimeout(res, ms)));
  const embedBatch = async (batch) => {
    for (let step = 0; ; step++) {
      try {
        return await embedTexts(s, batch.map(([, t]) => t), { env, timeoutMs: s.indexTimeoutMs, retries: 3, backoffMs: 400, priority: "index", ...titleOf ? { task: "document", titles: batch.map(([k]) => titles.get(k)) } : {}, ...limitMs > 0 ? { deferRateLimit: true } : {}, ...o.fetchFn ? { fetchFn: o.fetchFn } : {}, ...o.sleep ? { sleep: o.sleep } : {}, ...o.local ? { local: o.local } : {} });
      } catch (e) {
        if (limitMs <= 0 || !(e instanceof EmbedError) || !e.rateLimited) throw e;
        const asked = e.retryAfterMs ?? 0;
        const left = limitMs - waited;
        if (Math.max(asked, 1e3) > left) throw new EmbedError("error", `${e.message}; waiting ${asked > left ? `the ${secondsOf(asked)} it asks for ` : "longer "}would pass the limit of ${secondsOf(limitMs)} (embedding.rateLimitWaitMs; ${secondsOf(waited)} already waited)`, e.status);
        const waitMs = Math.min(left, Math.max(asked, Math.min(RATE_LIMIT_MAX_BACKOFF_MS, RATE_LIMIT_FIRST_WAIT_MS * 2 ** step)));
        flush();
        o.onWait?.({ status: e.status, waitMs, waitedMs: waited, limitMs, done, total: todo.length });
        await sleep(waitMs);
        waited += waitMs;
      }
    }
  };
  try {
    for (let i = 0; i < todo.length; i += s.batch) {
      const batch = todo.slice(i, i + s.batch);
      const tb = Date.now();
      const vecs = await embedBatch(batch);
      const d = vecs[0].length;
      if (!dim) dim = d;
      else if (d !== dim) throw new EmbedError("error", `the ${isLocal ? "model" : "endpoint"} returned ${d}-dimension vectors and the stored ones have ${dim}: run nexus-librarian index ${id} --force to embed everything again`);
      batch.forEach(([k], j) => keep.set(k, encodeRow(vecs[j], s.quantize)));
      done += batch.length;
      o.onProgress?.({ done, total: todo.length, ms: Date.now() - tb });
      if (++batches % flushEvery === 0) flush();
    }
  } catch (e) {
    try {
      flush();
    } catch {
    }
    const msg = e instanceof EmbedError ? e.message : String(e?.message ?? e).slice(0, 120);
    return out({ state: "failed", exitCode: 1, total: entries.size, reused: keep.size - done, embedded: done, estimate, lines: [`${id}: embedding stopped after ${num(done)} of ${num(todo.length)} passages: ${msg}. What was embedded is kept; run nexus-librarian index ${id} again to continue.`, ...e instanceof EmbedError && e.fix ? [`  Fix: ${e.fix}.`] : []] });
  }
  flush();
  return out({ state: "embedded", total: entries.size, reused: keep.size - done, embedded: done, estimate, lines: [`${id}: embedded ${num(done)} passages (${num(keep.size - done)} reused) with ${s.model}, ${dim}-d ${s.quantize}, ${Date.now() - t0} ms`] });
}

// src/retrieve.ts
import fs9 from "node:fs";
import path12 from "node:path";

// src/cite.ts
import path11 from "node:path";
var isPdf = (loc) => path11.extname(loc.src).toLowerCase() === ".pdf";
var pagesText = (loc) => `p.${loc.page}${loc.pageEnd !== void 0 && loc.page !== void 0 && loc.pageEnd > loc.page ? "-" + loc.pageEnd : ""}`;
function formatCite(rel, loc) {
  if (loc.pageSource === "pdf-copy" && loc.page !== void 0 && loc.sheet === void 0) return `${rel}, ${pagesText(loc)}${loc.pageApprox ? " approx." : ""} (PDF copy)`;
  if (loc.sheet !== void 0) return `${rel} \u203A ${loc.sheet}${loc.range ? "!" + loc.range : ""}`;
  if (isPdf(loc) && loc.page !== void 0) return `${rel}, p.${loc.page}${loc.pageEnd !== void 0 && loc.pageEnd > loc.page ? "-" + loc.pageEnd : ""}${loc.ocr ? " (OCR)" : ""}`;
  const trail = (loc.headingPath ?? []).filter(Boolean);
  return `${rel}${trail.length ? " \u203A " + trail.join(" \u203A ") : ""}${loc.page !== void 0 ? ` (p.${loc.page} approx.)` : ""}`;
}
function openAt(loc, copy) {
  const name2 = path11.basename(loc.src);
  if (copy !== void 0 && loc.pageSource === "pdf-copy" && loc.page !== void 0 && loc.sheet === void 0) return { path: copy, page: loc.page, kind: "pdf-copy", hint: `Open the PDF copy at page ${loc.page}${loc.pageEnd !== void 0 && loc.pageEnd > loc.page ? ` (the passage continues to page ${loc.pageEnd})` : ""}${loc.pageApprox ? " (the page is approximate)" : ""}`, original: loc.src };
  if (loc.sheet !== void 0) return { path: loc.src, sheet: loc.sheet, ...loc.range ? { range: loc.range } : {}, hint: `Open ${name2}, go to sheet "${loc.sheet}"${loc.range ? ` and select ${loc.range} (Ctrl+G / Go To)` : ""}.` };
  if (isPdf(loc) && loc.page !== void 0) return { path: loc.src, page: loc.page, hint: `Open ${name2} at page ${loc.page}${loc.pageEnd !== void 0 && loc.pageEnd > loc.page ? ` (the passage continues to page ${loc.pageEnd})` : ""}.` };
  const trail = (loc.headingPath ?? []).filter(Boolean);
  const last = trail[trail.length - 1];
  return { path: loc.src, ...loc.page !== void 0 ? { page: loc.page } : {}, hint: `Open ${name2}${last ? ` and find the heading "${last}"` : ""}${loc.page !== void 0 ? ` (around page ${loc.page}; page numbers in Word documents are approximate)` : ""}.` };
}

// src/retrieve.ts
var headCache = /* @__PURE__ */ new Map();
function headerMatches(file, pattern) {
  const k = file + "|" + pattern;
  const got = headCache.get(k);
  if (got !== void 0) return got;
  let hit = false;
  try {
    const fd = fs9.openSync(file, "r");
    try {
      const buf = Buffer.alloc(1500);
      const n3 = fs9.readSync(fd, buf, 0, 1500, 0);
      hit = new RegExp(pattern).test(buf.toString("utf8", 0, n3));
    } finally {
      fs9.closeSync(fd);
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
var SIMILARITY = Symbol("nexus-librarian.similarity");
function inFrontMatter(h, first) {
  if (!first || first.loc || h.end >= first.start || !isMarkdownExt(path12.extname(h.file).toLowerCase())) return false;
  try {
    return h.end <= frontMatterLines(fs9.readFileSync(h.file, "utf8").split(/\r?\n/));
  } catch {
    return false;
  }
}
var origOf = (c) => c.loc?.src ?? c.file;
var allowOf = (mo) => {
  const t = mo?.test;
  return t ? (c) => t(mo.docs.get(origOf(c))) : void 0;
};
var metaOf = (mo, c) => {
  const m = mo?.docs.get(origOf(c));
  return m ? { meta: structuredClone(m) } : {};
};
var RRF_K = 60;
var SECOND_PASS_SCORE = 0.01;
function search(corpus, query, k, storeDir, env = process.env, mo) {
  const idx = buildIndex(corpus, storeDir);
  if (!idx.chunks.length) return [];
  const allow = allowOf(mo);
  const LEX = Number(env["LIBRARIAN_LEX_DEPTH"] ?? poolSettings(corpus).wordDepth ?? DEFAULT_WORD_DEPTH), SEM = Number(env["LIBRARIAN_SEM_DEPTH"] ?? 8);
  const lex = bm25For(idx.chunks, corpus).search(stripAnswerInstruction(query), LEX, allow);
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
    const mirror = path12.join(path12.dirname(indexPath(storeDir, corpus.id)), "mirror");
    const semRoots = fs9.existsSync(mirror) ? [...corpus.paths, mirror] : corpus.paths;
    const semHits = semRoots.flatMap((root) => sgrepSearch(query, root, ASK, path12.join(storeDir, ".sgrep-cache"), env, sgrepHintOf(corpus)));
    const semUse = allow ? semHits.filter((h) => {
      const cs = byFile.get(h.file);
      return !!cs && allow(cs.find((c) => h.start <= c.end && h.end >= c.start) ?? cs[0]);
    }) : semHits;
    rankSemantic(semUse.filter((h) => !inFrontMatter(h, byFile.get(h.file)?.[0])), floor, SEM).forEach((h, i) => {
      const cs = byFile.get(h.file);
      if (!cs) return;
      const best = cs.find((c) => h.start <= c.end && h.end >= c.start) ?? cs[0];
      add(best, i + 1, "semantic", h.score);
    });
  }
  const wt = (c) => {
    let m = 1;
    const file = c.file;
    const base = path12.basename(c.loc?.src ?? file);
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
    ...e.chunk.loc ? locFields(corpus, storeDir, roots, e.chunk.loc) : {},
    ...metaOf(mo, e.chunk)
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
    const x = path12.relative(r, f);
    if (!x.startsWith("..")) return x;
  }
  return f;
};
var locFields = (corpus, storeDir, roots, loc) => ({ loc, cite: formatCite(relTo(roots, loc.src), loc), open: openAt(loc, loc.pageSource === "pdf-copy" ? pdfCopyPathFor(corpus, storeDir, loc.src) : void 0) });
async function searchAsync(corpus, cfg, query, k, storeDir, env = process.env, ctx = { queries: /* @__PURE__ */ new Map() }, mo) {
  const r = resolveEmbedding(cfg, corpus, env);
  const engine = engineOf(cfg, corpus);
  corpus = withPool(cfg, corpus);
  if (r.kind === "none") return { hits: search(corpus, query, k, storeDir, env, mo) };
  if (r.kind === "off") return { hits: search(corpus, query, k, storeDir, env, mo), ...r.killed ? { note: `Neural embeddings are switched off (LIBRARIAN_EMBEDDING=off) for ${corpus.id}; ${fallbackLabel(engine === "embedding" ? "auto" : engine, env, sgrepHintOf(corpus))}.` } : {} };
  if (r.kind === "invalid") return { hits: search(engine === "embedding" ? { ...corpus, semantic: false } : corpus, query, k, storeDir, env, mo), note: `Neural embeddings were not used for ${corpus.id}: ${r.reason}; ${fallbackLabel(engine, env, sgrepHintOf(corpus))}.` };
  const s = r.s;
  const idx = buildIndex(corpus, storeDir);
  if (!idx.chunks.length) return { hits: [] };
  const allow = allowOf(mo);
  const LEX = Number(env["LIBRARIAN_LEX_DEPTH"] ?? poolSettings(corpus).wordDepth ?? DEFAULT_WORD_DEPTH), SEM = Number(env["LIBRARIAN_SEM_DEPTH"] ?? 8);
  const lex = bm25For(idx.chunks, corpus).search(stripAnswerInstruction(query), LEX, allow);
  const score = /* @__PURE__ */ new Map();
  const LEXW = corpus.lexWeight ?? Number(env["LIBRARIAN_LEX_W"] ?? 2);
  const add = (c, rank, via, o = {}) => {
    const e = score.get(c.id) ?? { chunk: c, s: 0, via: /* @__PURE__ */ new Set(), sem: 0, nsem: 0, cover: 0, neu: false };
    e.sem = Math.max(e.sem, o.sem ?? 0);
    e.nsem = Math.max(e.nsem, o.nsem ?? 0);
    e.cover = Math.max(e.cover, o.cover ?? 0);
    e.neu = e.neu || o.neu === true;
    e.s += (o.w ?? (via === "bm25" ? LEXW : 1)) / (RRF_K + rank);
    e.via.add(via);
    score.set(c.id, e);
  };
  lex.forEach((h, i) => add(h.chunk, i + 1, "bm25", { cover: h.cover }));
  const neural = engine === "sgrep" ? null : await neuralHits(corpus, s, query, idx.chunks, storeDir, env, ctx, env["LIBRARIAN_SEM_DEPTH"] !== void 0 ? SEM : s.depth, allow);
  if (neural?.outcome.state === "ok") neural.hits.filter((h) => !h.fill).forEach((h, i) => add(h.chunk, i + 1, "semantic", { nsem: h.score }));
  const second = !lex.length && neural?.outcome.state === "ok" && neural.hits.length ? bm25For(idx.chunks, corpus).search(stripAnswerInstruction(query), LEX, allow, s.wordsFloor) : [];
  const useSgrep = s.engine === "both" || s.engine === "auto" && neural?.outcome.state !== "ok";
  if (useSgrep) {
    const byFile = /* @__PURE__ */ new Map();
    for (const c of idx.chunks) (byFile.get(c.file) ?? byFile.set(c.file, []).get(c.file)).push(c);
    const floor = corpus.semanticMin ?? 0.3;
    const ASK = Math.max(SEM * 5, 40);
    const mirror = path12.join(path12.dirname(indexPath(storeDir, corpus.id)), "mirror");
    const semRoots = fs9.existsSync(mirror) ? [...corpus.paths, mirror] : corpus.paths;
    const semHits = semRoots.flatMap((root) => sgrepSearch(query, root, ASK, path12.join(storeDir, ".sgrep-cache"), env, sgrepHintOf(corpus)));
    const semUse = allow ? semHits.filter((h) => {
      const cs = byFile.get(h.file);
      return !!cs && allow(cs.find((c) => h.start <= c.end && h.end >= c.start) ?? cs[0]);
    }) : semHits;
    rankSemantic(semUse.filter((h) => !inFrontMatter(h, byFile.get(h.file)?.[0])), floor, SEM).forEach((h, i) => {
      const cs = byFile.get(h.file);
      if (!cs) return;
      const best = cs.find((c) => h.start <= c.end && h.end >= c.start) ?? cs[0];
      add(best, i + 1, "semantic", { sem: h.score });
    });
  }
  const wt = (c) => {
    let m = 1;
    const file = c.file;
    const base = path12.basename(c.loc?.src ?? file);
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
  const admitted = [...score.values()].filter((e) => e.via.has("bm25") || e.sem >= semOnlyMin || e.nsem >= s.semanticMin).map((e) => ({ ...e, s: e.s * wt(e.chunk) })).sort((a, b) => b.s - a.s);
  const sims = cfg.rerank?.blendBy === "similarity" && neural?.outcome.state === "ok" ? new Map(neural.hits.map((h) => [h.chunk.id, h.score])) : null;
  const toHit = (e, i) => ({
    ...sims ? { [SIMILARITY]: sims.get(e.chunk.id) ?? 0 } : {},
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
    ...e.chunk.loc ? locFields(corpus, storeDir, roots, e.chunk.loc) : {},
    ...metaOf(mo, e.chunk)
  });
  const hits = admitted.slice(0, k).map(toHit);
  const taken = new Set(admitted.map((e) => e.chunk.id));
  const extraE = [];
  neural?.hits.forEach((h, i) => {
    if (h.fill && !taken.has(h.chunk.id)) {
      taken.add(h.chunk.id);
      extraE.push({ chunk: h.chunk, s: 1 / (RRF_K + i + 1) * wt(h.chunk), via: /* @__PURE__ */ new Set(["semantic"]), sem: 0, nsem: h.score, cover: 0, neu: true });
    }
  });
  second.forEach((h, i) => {
    if (!taken.has(h.chunk.id)) {
      taken.add(h.chunk.id);
      extraE.push({ chunk: h.chunk, s: SECOND_PASS_SCORE / (RRF_K + i + 1) * wt(h.chunk), via: /* @__PURE__ */ new Set(["bm25"]), sem: 0, nsem: 0, cover: h.cover, neu: false });
    }
  });
  const extra = extraE.sort((a, b) => b.s - a.s).map(toHit);
  const note = neural ? neuralNote(corpus.id, neural.outcome, fallbackLabel(engine, env, sgrepHintOf(corpus))) : null;
  return { hits, ...extra.length ? { extra } : {}, ...note ? { note } : {} };
}

// src/embed/rerankStatus.ts
function localRerankFacts(l, o = {}) {
  const mf = modelFacts(l.modelDir, l.modelFile);
  const cwd = o.cwd ?? o.local?.cwd ?? process.cwd();
  const rt = locateRuntime({ ...l.runtimeDir ? { runtimeDir: l.runtimeDir } : {}, cwd, ...o.local?.runtimeFrom ? { runtimeFrom: o.local.runtimeFrom } : {} });
  const standIn = !!(o.local?.backend || o.local?.backendModule);
  const rr = peekLocalReranker({ modelDir: l.modelDir, modelFile: l.modelFile, threads: l.threads, ...l.runtimeDir ? { runtimeDir: l.runtimeDir } : {} }, { ...o.local, cwd });
  const st = rr?.state();
  const info = st?.info;
  const facts = {
    provider: "local",
    modelDir: l.modelDir,
    modelDirFound: mf.dirExists,
    modelFile: l.modelFile,
    modelFileFound: mf.model.exists,
    ...mf.model.bytes !== void 0 ? { modelBytes: mf.model.bytes } : {},
    tokenizerFound: mf.tokenizer.exists,
    ...mf.tokenizer.bytes !== void 0 ? { tokenizerBytes: mf.tokenizer.bytes } : {},
    runtime: standIn ? { found: true, version: "stand-in", via: "a runtime given by the host", looked: [] } : rt.found ? { found: true, path: rt.packageDir, version: rt.version, via: rt.via === "runtimeDir" ? "runtimeDir" : rt.via === "install" ? "the librarian's own install" : "the current project", looked: rt.looked } : { found: false, looked: rt.looked },
    ...standIn ? {} : { runtimeTelemetry: telemetryState() },
    ...l.runtimeDir ? { runtimeDir: l.runtimeDir } : {},
    threads: l.threads,
    maxTokens: l.maxTokens,
    ...info && st ? { found: { runtime: info.runtime, modelSha256: info.modelSha256, tokenizerSha256: info.tokenizerSha256 }, loaded: { loadMs: info.loadMs, hashMs: info.hashMs, loadedAt: info.loadedAt, thread: st.thread, rssMb: Math.round(process.memoryUsage().rss / 1048576) } } : {},
    ...st?.loading ? { loading: { ms: st.loadingMs ?? 0 } } : {}
  };
  const bad2 = localProblem(facts, "rerank");
  if (bad2) facts.problem = bad2;
  return facts;
}
async function loadRerankFacts(l, o = {}) {
  const rr = getLocalReranker({ modelDir: l.modelDir, modelFile: l.modelFile, threads: l.threads, ...l.runtimeDir ? { runtimeDir: l.runtimeDir } : {} }, { ...o.local, cwd: o.cwd ?? o.local?.cwd ?? process.cwd() });
  await rr.prepare({ retry: true, ...o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}, ...coldWaitOf(o.local) });
  return localRerankFacts(l, o);
}

// src/rerank.ts
import path13 from "node:path";
var DEFAULT_RERANK_TOP_N = 24;
var DEFAULT_RERANK_BLEND = 0.5;
var DEFAULT_RERANK_MAX_CHARS = 2e3;
var DEFAULT_RERANK_TIMEOUT_MS = 6e3;
var WORKERS_AI_BASE_URL = "https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/run";
var MAX_KEEP_FUSED = 20;
var DEFAULT_RERANK_DOCUMENT_SLOTS = 4;
var DEFAULT_LOCAL_RERANK_MODEL_FILE = "model_int8.onnx";
var DEFAULT_LOCAL_RERANK_THREADS = 2;
var DEFAULT_LOCAL_RERANK_MAX_TOKENS = 256;
var DEFAULT_LOCAL_RERANK_TOP_N = 12;
var DEFAULT_LOCAL_RERANK_TIMEOUT_MS = 2500;
var LOCAL_RERANK_BATCH = 8;
var LOCAL_RERANK_HOST = "in-process";
var RERANK_RESERVED_CANDIDATES = 4;
var RERANK_FUSED_KEEP = 3;
var RERANK_MAX_ADMITTED = 2;
var RERANK_MIN_LISTED_TO_ADMIT = 3;
var MAX_REPLY_BYTES = 1e6;
var MAX_QUERY_CHARS = 2e3;
function rerankKilled(env = process.env) {
  return ["1", "true", "yes", "on"].includes(String(env["LIBRARIAN_NO_RERANK"] ?? "").trim().toLowerCase());
}
var ENV_NAME3 = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
var isInt4 = (v, lo, hi) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
var isNum2 = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
function commonProblem(b) {
  if (b.topN !== void 0 && !isInt4(b.topN, 2, 50)) return "topN must be a whole number between 2 and 50";
  if (b.blend !== void 0 && !isNum2(b.blend, 0, 1)) return "blend must be a number between 0 (the fused order) and 1 (the reranker order)";
  if (b.maxChars !== void 0 && !isInt4(b.maxChars, 100, 2e4)) return "maxChars must be a whole number between 100 and 20000";
  if (b.timeoutMs !== void 0 && !isNum2(b.timeoutMs, 100, 6e5)) return "timeoutMs must be between 100 and 600000";
  if (b.blendBy !== void 0 && b.blendBy !== "rank" && b.blendBy !== "similarity") return 'blendBy must be "rank" or "similarity"';
  if (b.keepFused !== void 0 && !isInt4(b.keepFused, 0, MAX_KEEP_FUSED)) return `keepFused must be a whole number between 0 and ${MAX_KEEP_FUSED}`;
  return null;
}
var orderSettings = (b) => ({ ...b.blendBy === "similarity" ? { blendBy: "similarity" } : {}, ...b.keepFused !== void 0 && b.keepFused !== RERANK_FUSED_KEEP ? { keepFused: b.keepFused } : {} });
var slotsOf = (v, topN) => v === "half" ? Math.floor(topN / 2) : Math.min(v, topN);
var defaultSlots = (topN) => Math.min(DEFAULT_RERANK_DOCUMENT_SLOTS, Math.floor(topN / 2));
function documentSlotsOf(b, searched, topN) {
  const bad2 = (v) => v !== void 0 && v !== "half" && !isInt4(v, 0, topN);
  const say = `documentSlots must be "half" or a whole number from 0 to topN (${topN} here)`;
  if (bad2(b.documentSlots)) return { problem: say };
  const wrong = searched.find((c) => bad2(c.rerank?.documentSlots));
  if (wrong) return { problem: `library "${wrong.id ?? ""}": ${say}` };
  const block = b.documentSlots === void 0 ? defaultSlots(topN) : slotsOf(b.documentSlots, topN);
  const own = Object.fromEntries(searched.flatMap((c) => c.rerank?.documentSlots === void 0 ? [] : [[c.id ?? "", slotsOf(c.rerank.documentSlots, topN)]]));
  const each = searched.map((c) => c.rerank?.documentSlots === void 0 ? block : slotsOf(c.rerank.documentSlots, topN));
  return { slots: each.length ? Math.max(...each) : block, ...Object.keys(own).length ? { own } : {} };
}
function resolveLocal(b, searched) {
  const bad2 = (reason) => ({ kind: "invalid", reason });
  if (typeof b.model !== "string" || !b.model.trim()) return bad2('model is required for the "local" provider (a name for the model, shown in the reports, for example "ms-marco-MiniLM-L-12-v2")');
  if (b.model.length > 200) return bad2("model must be a text of at most 200 characters");
  if (typeof b.modelDir !== "string" || !b.modelDir.trim()) return bad2('modelDir is required for the "local" provider (the absolute folder that holds the model file and tokenizer.json)');
  if (!path13.isAbsolute(b.modelDir)) return bad2("modelDir must be an absolute path");
  if (b.runtimeDir !== void 0 && (typeof b.runtimeDir !== "string" || !path13.isAbsolute(b.runtimeDir))) return bad2("runtimeDir must be an absolute path (a folder whose node_modules holds onnxruntime-node)");
  if (b.modelFile !== void 0 && (typeof b.modelFile !== "string" || !b.modelFile.trim() || b.modelFile !== path13.basename(b.modelFile) || b.modelFile.includes("\\"))) return bad2("modelFile must be a file name inside modelDir, without a folder");
  if (b.threads !== void 0 && !isInt4(b.threads, 1, 64)) return bad2("threads must be a whole number between 1 and 64");
  if (b.maxTokens !== void 0 && !isInt4(b.maxTokens, 16, 512)) return bad2("maxTokens must be a whole number between 16 and 512");
  const common = commonProblem(b);
  if (common) return bad2(common);
  const ds = documentSlotsOf(b, searched, b.topN ?? DEFAULT_LOCAL_RERANK_TOP_N);
  if ("problem" in ds) return bad2(ds.problem);
  const local = { modelDir: path13.resolve(b.modelDir), modelFile: b.modelFile ?? DEFAULT_LOCAL_RERANK_MODEL_FILE, ...b.runtimeDir ? { runtimeDir: path13.resolve(b.runtimeDir) } : {}, threads: b.threads ?? DEFAULT_LOCAL_RERANK_THREADS, maxTokens: b.maxTokens ?? DEFAULT_LOCAL_RERANK_MAX_TOKENS };
  return { kind: "on", s: { provider: "local", local, baseUrl: "", host: LOCAL_RERANK_HOST, private: true, model: b.model.trim(), topN: b.topN ?? DEFAULT_LOCAL_RERANK_TOP_N, blend: b.blend ?? DEFAULT_RERANK_BLEND, maxChars: b.maxChars ?? DEFAULT_RERANK_MAX_CHARS, timeoutMs: b.timeoutMs ?? DEFAULT_LOCAL_RERANK_TIMEOUT_MS, documentSlots: ds.slots, ...orderSettings(b) } };
}
var MODEL_PATH = /^@?[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
var ACCOUNT_ID = /^[A-Za-z0-9_-]{1,64}$/;
function workersAiBlock(b, env) {
  if (typeof b.model !== "string" || !b.model.trim()) return { problem: 'model is required for the "workers-ai" provider (for example "@cf/baai/bge-reranker-base")' };
  const model = b.model.trim();
  if (!MODEL_PATH.test(model) || model.split("/").some((x) => x === "." || x === "..")) return { problem: 'model must be a model name such as "@cf/baai/bge-reranker-base"' };
  if (b.accountIdEnv !== void 0 && (typeof b.accountIdEnv !== "string" || !ENV_NAME3.test(b.accountIdEnv))) return { problem: "accountIdEnv must be the NAME of an environment variable" };
  const base = typeof b.baseUrl === "string" && b.baseUrl ? b.baseUrl : WORKERS_AI_BASE_URL;
  if (!base.includes("{accountId}")) return { block: { ...b, baseUrl: base } };
  let account = typeof b.accountId === "string" ? b.accountId.trim() : void 0;
  if (!account && b.accountIdEnv) {
    account = env[b.accountIdEnv]?.trim();
    if (!account) return { problem: "the variable named in accountIdEnv is not set" };
  }
  if (!account) return { problem: 'accountId (or accountIdEnv, the name of a variable that holds it) is required for the "workers-ai" provider' };
  if (!ACCOUNT_ID.test(account)) return { problem: 'the account id must be 1 to 64 letters, digits, "-" or "_"' };
  return { block: { ...b, baseUrl: base.replaceAll("{accountId}", account) } };
}
function resolveRerank(cfg, searched, env = process.env) {
  let b = cfg.rerank;
  if (!b) return { kind: "none" };
  if (rerankKilled(env)) return { kind: "off", reason: "switched off with LIBRARIAN_NO_RERANK=1", killed: true };
  const bad2 = (reason) => ({ kind: "invalid", reason });
  if (b.provider !== void 0 && b.provider !== "cohere-compatible" && b.provider !== "tei" && b.provider !== "local" && b.provider !== "workers-ai") return bad2('provider must be "cohere-compatible", "tei", "workers-ai" or "local"');
  if (b.provider === "local") return resolveLocal(b, searched);
  const provider = b.provider ?? "cohere-compatible";
  if (provider === "workers-ai") {
    const w = workersAiBlock(b, env);
    if ("problem" in w) return bad2(w.problem);
    b = w.block;
  }
  if (typeof b.baseUrl !== "string" || !b.baseUrl) return bad2("baseUrl is required (for example http://127.0.0.1:8080)");
  let url;
  try {
    url = new URL(b.baseUrl);
  } catch {
    return bad2("baseUrl is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return bad2("baseUrl must start with http:// or https://");
  if (url.username || url.password) return bad2("baseUrl must not contain a user name or password (put the key in an environment variable and name it in apiKeyEnv)");
  if (provider === "cohere-compatible" && (typeof b.model !== "string" || !b.model.trim())) return bad2('model is required for the "cohere-compatible" provider');
  if (b.model !== void 0 && (typeof b.model !== "string" || b.model.length > 200)) return bad2("model must be a text of at most 200 characters");
  if (b.apiKeyEnv !== void 0 && (typeof b.apiKeyEnv !== "string" || !ENV_NAME3.test(b.apiKeyEnv))) return bad2("apiKeyEnv must be the NAME of an environment variable (the key itself must never be written in a configuration file)");
  {
    const common = commonProblem(b);
    if (common) return bad2(common);
  }
  const ds = documentSlotsOf(b, searched, b.topN ?? DEFAULT_RERANK_TOP_N);
  if ("problem" in ds) return bad2(ds.problem);
  if (b.private !== void 0 && typeof b.private !== "boolean") return bad2("private must be true or false");
  const isPrivate = isPrivateEndpoint(b.baseUrl);
  if (!isPrivate) {
    if (searched.some((c) => c.sensitive === true)) return { kind: "invalid", refusal: true, reason: "a library read by this search is marked sensitive: its passages may only go to a rerank endpoint on this machine or a private network (no setting lifts this)" };
    if (b.private !== false) return { kind: "invalid", refusal: true, reason: 'the endpoint is not on this machine or a private network, and "private" is true (the default): the passages of every search would be sent there. Use a local or private-network server, or set "private": false if you accept that' };
    if (url.protocol !== "https:") return { kind: "invalid", refusal: true, reason: "an endpoint outside this machine and private networks needs https" };
  }
  const s = {
    provider,
    baseUrl: b.baseUrl.replace(/\/+$/, ""),
    host: url.host,
    private: isPrivate,
    ...typeof b.model === "string" && b.model.trim() ? { model: b.model.trim() } : {},
    ...b.apiKeyEnv ? { apiKeyEnv: b.apiKeyEnv } : {},
    topN: b.topN ?? DEFAULT_RERANK_TOP_N,
    blend: b.blend ?? DEFAULT_RERANK_BLEND,
    maxChars: b.maxChars ?? DEFAULT_RERANK_MAX_CHARS,
    timeoutMs: b.timeoutMs ?? DEFAULT_RERANK_TIMEOUT_MS,
    documentSlots: ds.slots,
    ...orderSettings(b)
  };
  return { kind: "on", s };
}
var RerankError = class extends Error {
  constructor(state, message, status, fix) {
    super(message);
    this.state = state;
    this.status = status;
    this.fix = fix;
    this.name = "RerankError";
  }
};
var redact2 = (msg, key) => {
  let m = msg;
  if (key && key.length >= 4) m = m.split(key).join("***");
  return m.replace(/Bearer\s+\S+/gi, "Bearer ***").slice(0, 160);
};
var isAbort2 = (e) => {
  const n3 = e?.name;
  return n3 === "TimeoutError" || n3 === "AbortError";
};
var secs = (ms) => `${Math.round(ms / 100) / 10} s`.replace(/\.0 s$/, " s");
async function readCapped(res) {
  const rd = res.body?.getReader();
  if (!rd) {
    const t = await res.text();
    if (t.length > MAX_REPLY_BYTES) throw new RerankError("error", "the reply is too large");
    return t;
  }
  const parts = [];
  let n3 = 0;
  for (; ; ) {
    const { done, value } = await rd.read();
    if (done) break;
    n3 += value.length;
    if (n3 > MAX_REPLY_BYTES) {
      try {
        await rd.cancel();
      } catch {
      }
      throw new RerankError("error", "the reply is too large");
    }
    parts.push(value);
  }
  return Buffer.concat(parts).toString("utf8");
}
function parseScores(json, want) {
  const rows = Array.isArray(json) ? json : json?.results;
  if (!Array.isArray(rows)) throw new RerankError("error", "the reply holds no list of scores");
  if (rows.length !== want) throw new RerankError("error", `the reply holds ${rows.length} scores for ${want} passages`);
  const out = new Array(want).fill(Number.NaN);
  const seen = /* @__PURE__ */ new Set();
  for (const r of rows) {
    const o = r ?? {};
    if (typeof o.index !== "number" || !Number.isInteger(o.index) || o.index < 0 || o.index >= want) throw new RerankError("error", "a score names a passage that was not sent");
    if (seen.has(o.index)) throw new RerankError("error", "a passage is scored twice");
    const sc = typeof o.relevance_score === "number" ? o.relevance_score : o.score;
    if (typeof sc !== "number" || !Number.isFinite(sc)) throw new RerankError("error", "a score is not a number");
    seen.add(o.index);
    out[o.index] = sc;
  }
  return out;
}
function parseWorkersAiScores(json, want) {
  const j = json;
  if (j?.success === false) throw new RerankError("error", "the endpoint answered that the request failed");
  const rows = j?.result?.response ?? j?.response;
  if (!Array.isArray(rows)) throw new RerankError("error", "the reply holds no list of scores");
  return parseScores(rows.map((r) => ({ index: r?.id, score: r?.score })), want);
}
async function rerankScores(s, query, docs, o) {
  if (s.provider === "local") return localScores(s, query, docs, o);
  const fetchFn = o.fetchFn ?? fetch;
  const key = s.apiKeyEnv ? o.env[s.apiKeyEnv] : void 0;
  const q = query.slice(0, MAX_QUERY_CHARS);
  const workers = s.provider === "workers-ai";
  const body = JSON.stringify(workers ? { query: q, contexts: docs.map((text2) => ({ text: text2 })) } : s.provider === "tei" ? { query: q, texts: docs, truncate: true } : { model: s.model, query: q, documents: docs, top_n: docs.length });
  const url = s.baseUrl + (workers ? `/${s.model}` : "/rerank");
  const timeoutMsg = `the endpoint did not answer within ${secs(s.timeoutMs)}`;
  const ctl = new AbortController();
  let timer;
  const dead = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctl.abort();
      reject(new RerankError("timeout", timeoutMsg));
    }, s.timeoutMs);
  });
  const work = (async () => {
    let res;
    try {
      res = await fetchFn(url, { method: "POST", redirect: "error", signal: ctl.signal, headers: { "content-type": "application/json", ...key ? { authorization: `Bearer ${key}` } : {} }, body });
    } catch (e) {
      if (isAbort2(e)) throw new RerankError("timeout", timeoutMsg);
      const cause = e?.cause;
      const code = cause?.code ?? cause?.errors?.[0]?.code;
      throw new RerankError("error", redact2(`cannot reach the endpoint${code ? ` (${code})` : ""}`, key));
    }
    if (!res.ok) {
      try {
        await res.arrayBuffer();
      } catch {
      }
      throw new RerankError("error", res.status === 401 || res.status === 403 ? `HTTP ${res.status}: the endpoint refused the credentials (is the variable named in apiKeyEnv set?)` : `HTTP ${res.status} from the endpoint`, res.status);
    }
    let json;
    try {
      json = JSON.parse(await readCapped(res));
    } catch (e) {
      if (e instanceof RerankError) throw e;
      if (isAbort2(e)) throw new RerankError("timeout", timeoutMsg);
      throw new RerankError("error", "the endpoint answered with something that is not JSON");
    }
    return workers ? parseWorkersAiScores(json, docs.length) : parseScores(json, docs.length);
  })();
  work.catch(() => void 0);
  try {
    return await Promise.race([work, dead]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function localScores(s, query, docs, o) {
  const l = s.local;
  const rr = getLocalReranker({ modelDir: l.modelDir, modelFile: l.modelFile, threads: l.threads, ...l.runtimeDir ? { runtimeDir: l.runtimeDir } : {} }, { ...o.local ?? {} });
  try {
    return await rr.score(query.slice(0, MAX_QUERY_CHARS), docs, { maxTokens: l.maxTokens, batch: LOCAL_RERANK_BATCH, timeoutMs: s.timeoutMs, ...o.local?.coldWaitMs !== void 0 ? { coldWaitMs: o.local.coldWaitMs } : {} });
  } catch (e) {
    if (e instanceof LocalEmbedError) throw new RerankError(e.kind === "timeout" ? "timeout" : "error", e.message.slice(0, 300), void 0, e.fix?.replace("embedding.runtimeDir", "rerank.runtimeDir"));
    throw new RerankError("error", String(e?.message ?? e).slice(0, 160));
  }
}
function blendOrder(scores, blend) {
  const n3 = scores.length;
  const idx = scores.map((_, i) => i);
  const byRerank = [...idx].sort((a, b) => scores[b] - scores[a] || a - b);
  const rr = new Array(n3);
  byRerank.forEach((c, pos) => {
    rr[c] = pos;
  });
  const norm = (rank) => n3 > 1 ? 1 - rank / (n3 - 1) : 1;
  const total = idx.map((i) => (1 - blend) * norm(i) + blend * norm(rr[i]));
  return idx.sort((a, b) => total[b] - total[a] || scores[b] - scores[a] || a - b);
}
function blendValues(similarities, scores, blend) {
  const total = scores.map((s, i) => (1 - blend) * (similarities[i] ?? 0) + blend * s);
  return scores.map((_, i) => i).sort((a, b) => total[b] - total[a] || scores[b] - scores[a] || a - b);
}
function arrangeWindow(order, pool, k, keep = RERANK_FUSED_KEEP) {
  const head = order.length;
  const full = [...order, ...Array.from({ length: Math.max(0, pool - head) }, (_, i) => head + i)];
  const g = Math.max(0, Math.min(keep, Math.floor(k / 2), head));
  const take = /* @__PURE__ */ new Set();
  for (let i = 0; i < g; i++) take.add(i);
  for (const i of full) {
    if (take.size >= k) break;
    take.add(i);
  }
  return full.filter((i) => take.has(i));
}
var textOf = (h, maxChars) => (h.heading ? `${h.heading}
${h.text}` : h.text).slice(0, maxChars);
var cut = (pool, k) => pool.slice(0, k).map((h, i) => ({ ...h, n: i + 1 }));
var fusedKept = (reason, state, hits, k, note, fix) => ({ hits: cut(hits, k), info: { state, order: "fused", reason, ...fix ? { fix } : {} }, ...note ? { note } : {} });
function reduceReranked(reduce, ordered, window, k, keep) {
  const kept = reduce(ordered);
  const take = /* @__PURE__ */ new Set();
  const claim = (is) => {
    const i = kept.findIndex((h, at) => !take.has(at) && is(h));
    if (i >= 0) take.add(i);
  };
  for (const p of reduce(window).slice(0, Math.max(0, Math.min(keep, Math.floor(k / 2))))) claim((h) => h.corpus === p.corpus && (h.rel === p.rel || h.alsoIn?.includes(p.rel) === true));
  for (let i = 0; i < kept.length && take.size < k; i++) take.add(i);
  return kept.filter((_, i) => take.has(i));
}
function documentWindow(all, listed, owed, reduce, topN, slots) {
  const left = Math.max(0, topN - listed);
  const reserve = Math.max(0, Math.min(owed, slots, RERANK_RESERVED_CANDIDATES, topN - RERANK_MIN_LISTED_TO_ADMIT));
  const held = Math.max(Math.min(left, all.length - listed), reserve);
  const picked = /* @__PURE__ */ new Set();
  for (let i = 0; i < Math.min(listed, topN - held); i++) picked.add(i);
  for (let i = listed; i < listed + held; i++) picked.add(i);
  let covered = 0;
  if (slots > 0) {
    const list = all.slice(0, listed);
    const kept = reduce(list);
    const file = (h, rel = h.rel) => `${h.corpus}\0${rel}`;
    const passage = (h) => `${file(h)}\0${h.start}\0${h.end}`;
    const sameAs = /* @__PURE__ */ new Map();
    for (const h of kept) for (const rel of h.alsoIn ?? []) sameAs.set(file(h, rel), file(h));
    const documentOf = (h) => sameAs.get(file(h)) ?? file(h);
    const at = /* @__PURE__ */ new Map();
    list.forEach((h, i) => {
      if (!at.has(passage(h))) at.set(passage(h), i);
    });
    const best = /* @__PURE__ */ new Map();
    for (const h of kept) {
      if (best.size >= slots) break;
      const i = at.get(passage(h));
      if (i !== void 0 && !best.has(documentOf(h))) best.set(documentOf(h), i);
    }
    for (const [document, i] of best) {
      const places = /* @__PURE__ */ new Map();
      for (const j of [...picked].sort((a, b) => a - b)) if (j < listed) {
        const d = documentOf(all[j]);
        places.set(d, [...places.get(d) ?? [], j]);
      }
      if (!places.has(document)) {
        const most = [...places.values()].sort((a, b) => b.length - a.length || b[b.length - 1] - a[a.length - 1])[0];
        if (!most || most.length < 2) break;
        picked.delete(most[most.length - 1]);
        picked.add(i);
      }
      covered++;
    }
  }
  return { picked: [...picked].sort((a, b) => a - b), covered };
}
async function rerankHits(resolved, query, pool, k, o) {
  if (resolved.kind === "none") return { hits: cut(pool, k), info: { state: "skipped", order: "fused" } };
  if (resolved.kind === "off") return fusedKept(resolved.reason, "off", pool, k, `rerank: off (${resolved.reason}); the fused order is kept.`);
  if (resolved.kind === "invalid") return fusedKept(resolved.reason, "failed", pool, k, `rerank: failed (${resolved.refusal ? "refused: " : "settings: "}${resolved.reason}); the fused order is kept.`);
  const s = resolved.s;
  if (o.lexical) return fusedKept("words-only search", "skipped", pool, k);
  const list = o.perDocument?.candidates ?? pool;
  const extra = list.length ? o.extra ?? [] : [];
  const all = [...list, ...extra];
  const window = o.perDocument ? documentWindow(all, list.length, Math.min(extra.length, Math.max(0, s.topN - pool.length)), o.perDocument.reduce, s.topN, s.documentSlots ?? defaultSlots(s.topN)) : { picked: all.slice(0, s.topN).map((_, i) => i), covered: 0 };
  const head = window.picked.map((i) => all[i]);
  const admitted = window.picked.filter((i) => i < list.length).length;
  if (head.length < 2 || admitted < 1) return fusedKept("fewer than two passages", "skipped", pool, k);
  try {
    const scores = await rerankScores(s, query, head.map((h) => textOf(h, s.maxChars)), o);
    const own = scores.slice(0, admitted).sort((a, b) => a - b);
    const mid = Math.floor(own.length / 2);
    const bar = own.length < RERANK_MIN_LISTED_TO_ADMIT ? Number.POSITIVE_INFINITY : own.length % 2 ? own[mid] : (own[mid - 1] + own[mid]) / 2;
    const passing = Array.from({ length: head.length - admitted }, (_, j) => admitted + j).filter((i) => scores[i] > bar).sort((a, b) => scores[b] - scores[a] || a - b).slice(0, RERANK_MAX_ADMITTED);
    const dropped = /* @__PURE__ */ new Set();
    for (let i = admitted; i < head.length; i++) if (!passing.includes(i)) dropped.add(i);
    const keep = head.map((_, i) => i).filter((i) => !dropped.has(i));
    const remap = new Map(keep.map((from, to) => [from, to]));
    const sent = new Set(window.picked);
    const items = [...keep.map((i) => head[i]), ...list.filter((_, i) => !sent.has(i))];
    const bySim = s.blendBy === "similarity" && head.some((h) => h[SIMILARITY] !== void 0);
    const blended = bySim ? blendValues(head.map((h) => h[SIMILARITY] ?? 0), scores, s.blend) : blendOrder(scores, s.blend);
    const order = blended.filter((i) => !dropped.has(i)).map((i) => remap.get(i));
    const scored = (i) => ({ ...items[i], ...i < keep.length ? { rerankScore: Math.round(scores[keep[i]] * 1e5) / 1e5 } : {}, ...i < keep.length && keep[i] >= admitted ? { admittedBy: "rerank" } : {} });
    const picked = o.perDocument ? reduceReranked(o.perDocument.reduce, [...order, ...items.map((_, i) => i).slice(order.length)].map(scored), keep.map((_, i) => scored(i)), k, s.keepFused ?? RERANK_FUSED_KEEP) : arrangeWindow(order, items.length, k, s.keepFused).map(scored);
    const hits = picked.map((h, pos) => ({ ...h, n: pos + 1 }));
    return { hits, info: { state: "ok", order: "blend", blend: s.blend, candidates: head.length, ...bySim ? { blendBy: "similarity" } : {}, ...o.perDocument ? { perDocumentAfter: true } : {}, ...window.covered > 0 ? { documentSlots: window.covered } : {} }, ...s.blendBy === "similarity" && !bySim ? { note: "rerank: no meaning similarity for these passages (no neural embedding leg answered), so the ranks were blended, not the similarity and the score." } : {} };
  } catch (e) {
    const reason = e instanceof RerankError ? e.message : "the reranker failed";
    const fix = e instanceof RerankError ? e.fix : void 0;
    return fusedKept(reason, "failed", pool, k, `rerank: failed (${reason}); the fused order is kept.${fix ? ` fix: ${fix}` : ""}`, fix);
  }
}
function rerankReport(cfg, libraries, env = process.env, local) {
  const r = resolveRerank(cfg, libraries, env);
  if (r.kind === "none") return void 0;
  const b = cfg.rerank;
  const safeHost = (() => {
    try {
      return new URL(b.baseUrl || (b.provider === "workers-ai" ? WORKERS_AI_BASE_URL : "")).host || void 0;
    } catch {
      return void 0;
    }
  })();
  const named = { ...b.provider === "tei" || b.provider === "cohere-compatible" || b.provider === "local" || b.provider === "workers-ai" ? { provider: b.provider } : {}, ...b.provider === "local" ? { host: LOCAL_RERANK_HOST } : safeHost ? { host: safeHost } : {} };
  if (r.kind === "off") return { state: "off", reason: r.reason, ...named };
  if (r.kind === "invalid") return { state: "invalid", reason: r.reason, ...named };
  const s = r.s;
  const ds = documentSlotsOf(b, libraries, s.topN);
  const own = "own" in ds ? ds.own : void 0;
  const slotsSet = b.documentSlots !== void 0 || own !== void 0;
  const fromBlock = own !== void 0 && s.documentSlots !== void 0 && !Object.values(own).includes(s.documentSlots) ? b.documentSlots !== void 0 ? "block" : "default" : void 0;
  const base = { provider: s.provider, host: s.host, private: s.private, ...s.model ? { model: s.model } : {}, topN: s.topN, ...slotsSet && s.documentSlots !== void 0 ? { documentSlots: s.documentSlots } : {}, ...own ? { libraryDocumentSlots: own } : {}, ...fromBlock ? { documentSlotsFrom: fromBlock } : {}, blend: s.blend, maxChars: s.maxChars, timeoutMs: s.timeoutMs, ...s.blendBy ? { blendBy: s.blendBy } : {}, ...s.keepFused !== void 0 ? { keepFused: s.keepFused } : {} };
  if (s.provider === "local") {
    const facts = localRerankFacts(s.local, { ...local ? { local } : {} });
    return facts.problem ? { state: "error", reason: facts.problem.reason, fix: facts.problem.fix, ...base, local: facts } : { state: "configured", ...base, local: facts };
  }
  return { state: "configured", ...base, ...s.apiKeyEnv ? { keySet: !!env[s.apiKeyEnv] } : {} };
}
async function probeRerank(cfg, libraries, env, report, probeQuery, o = {}) {
  if (report.state !== "configured") return report;
  const r = resolveRerank(cfg, libraries, env);
  if (r.kind !== "on") return report;
  const t0 = Date.now();
  if (r.s.provider === "local") {
    try {
      const facts = await loadRerankFacts(r.s.local, { ...o.local ? { local: o.local } : {}, timeoutMs: Math.max(r.s.timeoutMs, 6e4) });
      const t1 = Date.now();
      await rerankScores(r.s, probeQuery, ["an overview of the main topics", "a list of unrelated items"], { env, ...o.local ? { local: o.local } : {} });
      return { ...report, state: "ok", local: facts, probe: { state: "ok", ms: Date.now() - t1 } };
    } catch (e) {
      const facts = localRerankFacts(r.s.local, { ...o.local ? { local: o.local } : {} });
      const ee = e instanceof RerankError ? e : e instanceof LocalEmbedError ? new RerankError(e.kind === "timeout" ? "timeout" : "error", e.message.slice(0, 300), void 0, e.fix?.replace("embedding.runtimeDir", "rerank.runtimeDir")) : new RerankError("error", "the reranker failed");
      return { ...report, state: ee.state, local: facts, ...ee.fix ? { fix: ee.fix } : {}, probe: { state: ee.state, ms: Date.now() - t0, message: ee.message } };
    }
  }
  try {
    await rerankScores(r.s, probeQuery, ["an overview of the main topics", "a list of unrelated items"], { env, ...o.fetchFn ? { fetchFn: o.fetchFn } : {} });
    return { ...report, state: "ok", probe: { state: "ok", ms: Date.now() - t0 } };
  } catch (e) {
    const ee = e;
    const timeout = ee instanceof RerankError && ee.state === "timeout";
    return { ...report, state: timeout ? "timeout" : "error", probe: { state: timeout ? "timeout" : "error", ms: Date.now() - t0, message: ee instanceof RerankError ? ee.message : "the endpoint failed" } };
  }
}
function slotsLabel(r) {
  if (r.documentSlots === void 0) return "";
  const own = Object.entries(r.libraryDocumentSlots ?? {});
  if (!own.length) return `, document slots ${r.documentSlots}`;
  const say = (list) => list.map(([id, n3]) => `library ${id}: ${n3}`).join(", ");
  const by = own.filter(([, n3]) => n3 === r.documentSlots);
  const smaller = own.filter(([, n3]) => n3 !== r.documentSlots);
  const from = by.length ? `set by ${say(by)}` : r.documentSlotsFrom === "block" ? "set by the rerank block" : "the default";
  return `, document slots ${r.documentSlots} (${from}${smaller.length ? `; ${say(smaller)}, and the largest counts` : ""})`;
}
var orderLabel = (r) => `${r.blendBy === "similarity" ? " of meaning similarity and reranker score" : ""}${r.keepFused !== void 0 ? `, first ${r.keepFused} of the fused order always kept` : ""}`;
var mb = (b) => `${Math.round(b / 104857.6) / 10} MB`;
var hash12 = (h) => h ? h.slice(0, 12) : "not computed";
function formatLocalRerank(r) {
  const l = r.local;
  if (!l) return [];
  const ms = r.probe ? `${String(r.probe.ms).padStart(6)} ms  ` : "";
  const what = `built-in cross-encoder ${r.model ?? ""} (in this process: passages stay inside it)`;
  const detail = `${l.modelFile} ${l.modelFileFound ? mb(l.modelBytes ?? 0) : "NOT FOUND"}; ${l.threads} threads, top ${r.topN} passages of up to ${l.maxTokens} tokens, blend ${r.blend}${orderLabel(r)}${slotsLabel(r)}`;
  const out = [];
  switch (r.state) {
    case "timeout":
    case "error":
      out.push(`rerank ${r.state}  ${ms}${r.probe?.message ?? r.reason ?? "the reranker did not work"} (${what}): results keep the fused order.`);
      break;
    default:
      out.push(`rerank ${r.state}  ${ms}${what}: ${detail}${r.state === "configured" ? "; the model was not loaded (nexus-librarian doctor loads it)" : ""}`);
  }
  if (r.fix) out.push(`  fix: ${r.fix}`);
  out.push(`    model folder ${l.modelDir}: ${l.modelFile} ${l.modelFileFound ? mb(l.modelBytes ?? 0) : "NOT FOUND"}, tokenizer.json ${l.tokenizerFound ? "found" : "NOT FOUND"}`);
  out.push(l.runtime.found ? `    runtime onnxruntime-node ${l.runtime.version}${l.runtime.path ? ` at ${l.runtime.path}` : ""} (${l.runtime.via})` : `    runtime NOT FOUND; looked in: ${l.runtime.looked.join("; ")}`);
  if (l.runtimeTelemetry) out.push(`    ${runtimeTelemetryLine(l.runtimeTelemetry)}`);
  if (l.loaded) out.push(`    loaded in ${l.loaded.loadMs} ms (hashing ${l.loaded.hashMs} ms), running in ${l.loaded.thread === "worker" ? "a worker thread" : "the calling thread"}; weights ${hash12(l.found?.modelSha256)}, tokenizer ${hash12(l.found?.tokenizerSha256)}; resident memory of the process ${l.loaded.rssMb} MB`);
  else if (l.loading) out.push(`    the model is loading (${Math.round(l.loading.ms / 100) / 10} s so far)`);
  else out.push("    not loaded in this process (the weights and tokenizer are hashed when the model loads)");
  return out;
}
function formatRerank(r) {
  if (!r) return [];
  if (r.provider === "local" && r.local) return formatLocalRerank(r);
  const where = r.host ? `${r.model ? `${r.model} at ` : ""}${r.host}${r.private === false ? " (NOT a private network: the passages of every search are sent there)" : ""}` : "";
  const ms = r.probe ? `${String(r.probe.ms).padStart(6)} ms  ` : "";
  switch (r.state) {
    case "off":
      return [`rerank off: ${r.reason ?? "not used"}`];
    case "invalid":
      return [`rerank invalid: the settings cannot be used: ${r.reason}. Results keep the fused order meanwhile.`];
    case "timeout":
    case "error":
      return [`rerank ${r.state}  ${ms}${r.probe?.message ?? "the endpoint did not work"} (${where}): results keep the fused order.`];
    default:
      return [`rerank ${r.state}  ${ms}${where} (top ${r.topN} passages of at most ${r.maxChars} characters, blend ${r.blend}${orderLabel(r)}${slotsLabel(r)})${r.state === "configured" ? "; the endpoint is not probed here (nexus-librarian doctor)" : ""}${r.keySet === false ? "; the variable named in apiKeyEnv is not set" : ""}`];
  }
}

// src/graphStore.ts
import { randomBytes as randomBytes2 } from "node:crypto";
import fs10 from "node:fs";
import path14 from "node:path";
var graphDir = (storeDir, corpusId) => path14.dirname(indexPath(storeDir, corpusId));
var graphPath = (storeDir, corpusId) => path14.join(graphDir(storeDir, corpusId), GRAPH_FILE);
var graphDocsPath = (storeDir, corpusId) => path14.join(graphDir(storeDir, corpusId), GRAPH_DOCS_FILE);
function writeJsonAtomic(file, value) {
  fs10.mkdirSync(path14.dirname(file), { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}.${randomBytes2(3).toString("hex")}.tmp`;
  try {
    fs10.writeFileSync(tmp, JSON.stringify(value), { mode: 384 });
    fs10.chmodSync(tmp, 384);
    fs10.renameSync(tmp, file);
  } catch (e) {
    try {
      fs10.unlinkSync(tmp);
    } catch {
    }
    throw e;
  }
}
var isObj5 = (x) => !!x && typeof x === "object" && !Array.isArray(x);
function readGraphFile(file) {
  let j;
  try {
    j = JSON.parse(fs10.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!isObj5(j) || j["version"] !== GRAPH_VERSION || !isObj5(j["entities"]) || !isObj5(j["mentions"]) || !isObj5(j["chunks"]) || !Array.isArray(j["relations"]) || !Array.isArray(j["documents"]) || !isObj5(j["counts"])) return null;
  return j;
}
function readDocsCache(file) {
  let j;
  try {
    j = JSON.parse(fs10.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!isObj5(j) || j["version"] !== 1 || j["rulesVersion"] !== GRAPH_RULES_VERSION || typeof j["settingsKey"] !== "string" || !isObj5(j["docs"])) return null;
  return j;
}
var memo3 = /* @__PURE__ */ new Map();
function loadGraphFile(storeDir, corpusId) {
  const file = graphPath(storeDir, corpusId);
  let st;
  try {
    st = fs10.statSync(file);
  } catch {
    memo3.delete(file);
    return null;
  }
  const hit = memo3.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.graph;
  const graph = readGraphFile(file);
  memo3.set(file, { mtimeMs: st.mtimeMs, size: st.size, graph });
  return graph;
}
function forgetGraph(storeDir, corpusId) {
  memo3.delete(graphPath(storeDir, corpusId));
}

// src/graphQuery.ts
import path15 from "node:path";

// src/graphRules.ts
import crypto4 from "node:crypto";
var CONTROL2 = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
var CLOSE_OF = { "(": ")", "[": "]", "{": "}" };
var OPEN_OF = { ")": "(", "]": "[", "}": "{" };
function closerOf(t, i) {
  const o = t[i];
  const c = CLOSE_OF[o];
  let d = 0;
  for (let j = i; j < t.length; j++) {
    if (t[j] === o) d++;
    else if (t[j] === c) {
      d--;
      if (d === 0) return j;
    }
  }
  return -1;
}
function hasOpener(t, j) {
  const c = t[j];
  const o = OPEN_OF[c];
  let d = 0;
  for (let k = j; k >= 0; k--) {
    if (t[k] === c) d++;
    else if (t[k] === o) {
      d--;
      if (d === 0) return true;
    }
  }
  return false;
}
function firstOpenBracket(t) {
  const stack = [];
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (CLOSE_OF[ch]) stack.push([ch, i]);
    else if (OPEN_OF[ch]) {
      const k = stack.map((x) => x[0]).lastIndexOf(OPEN_OF[ch]);
      if (k >= 0) stack.splice(k, 1);
    }
  }
  return stack.length ? Math.min(...stack.map((x) => x[1])) : -1;
}
var EDGE_CHAR = /[\s*_`"'“”‘’«»<>#:;,.\-–—]/;
function trimEnds(s) {
  let t = s;
  for (let guard = 0; guard < 60; guard++) {
    const before = t;
    while (t && EDGE_CHAR.test(t[0])) t = t.slice(1);
    while (t && EDGE_CHAR.test(t[t.length - 1])) t = t.slice(0, -1);
    if (!t) return t;
    const f = t[0];
    if (CLOSE_OF[f]) {
      const m = closerOf(t, 0);
      if (m < 0) t = t.slice(1);
      else if (m === t.length - 1) t = t.slice(1, -1);
    } else if (OPEN_OF[f]) t = t.slice(1);
    if (t) {
      const l = t[t.length - 1];
      if (CLOSE_OF[l]) t = t.slice(0, -1);
      else if (OPEN_OF[l] && !hasOpener(t, t.length - 1)) t = t.slice(0, -1);
    }
    if (t === before) break;
  }
  return t;
}
function cleanName(s) {
  let t = trimEnds(s.normalize("NFKC").replace(CONTROL2, " ").replace(/\s+/g, " "));
  if (t.length > 80) t = t.slice(0, 80);
  for (let guard = 0; guard < 20; guard++) {
    t = trimEnds(t);
    const i = firstOpenBracket(t);
    if (i < 0) break;
    t = t.slice(0, i);
  }
  return t;
}
function oneLine(s, max = 160) {
  const t = s.replace(CONTROL2, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "\u2026" : t;
}
function slug(s) {
  const t = s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (t.length <= 80) return t;
  return t.slice(0, 70).replace(/-+$/g, "") + "-" + crypto4.createHash("sha1").update(t).digest("hex").slice(0, 8);
}
function singular(w) {
  if (w.length < 4) return w;
  if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + "y";
  if (/(?:ss|us|is|ous)$/.test(w)) return w;
  if (/(?:[sxz]|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}
function termKey(name2) {
  const words = name2.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\s/-]+/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length) words[words.length - 1] = singular(words[words.length - 1]);
  return words.join(" ");
}
var identKey = (name2) => name2.normalize("NFKC").toUpperCase().replace(/[\s\u00a0_-]+/g, "-");
var standardName = (name2) => name2.replace(/^([A-Z]+(?:\/[A-Z]+)?)[\s\u00a0-]+/, "$1 ");
var GIVEN = new Set("james john robert michael william david richard joseph thomas charles christopher daniel matthew anthony mark donald steven paul andrew joshua kenneth kevin brian george timothy ronald edward jason jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott brandon benjamin samuel gregory alexander frank patrick raymond jack dennis jerry tyler aaron jose adam nathan henry douglas zachary peter kyle walter ethan jeremy harold keith christian roger noah gerald carl terry sean austin arthur lawrence jesse dylan bryan joe jordan billy bruce albert willie gabriel logan alan juan wayne roy ralph randy eugene vincent russell elijah louis bobby philip johnny mary patricia jennifer linda elizabeth barbara susan jessica sarah karen lisa nancy betty margaret sandra ashley kimberly emily donna michelle carol amanda dorothy melissa deborah stephanie rebecca sharon laura cynthia kathleen amy angela shirley anna brenda pamela emma nicole helen samantha katherine christine debra rachel carolyn janet catherine maria heather diane ruth julie olivia joyce virginia victoria kelly lauren christina joan evelyn judith megan andrea cheryl hannah jacqueline martha gloria teresa ann sara madison frances kathryn janice jean abigail alice julia judy sophia grace denise amber doris marilyn danielle beverly isabella theresa diana natalie brittany charlotte marie kayla alexis lori pierre jean luc marc hans klaus stefan jurgen wolfgang dieter heinz carlos miguel luis pedro jorge pablo diego fernando antonio manuel francisco javier ricardo raul sergio giovanni marco paolo giuseppe luca matteo andrei ivan dmitri sergei vladimir boris olga natasha irina svetlana wei li chen hiroshi takeshi kenji akira yuki haruto ahmed mohamed mohammed ali omar hassan ibrahim fatima aisha priya anil rajesh sanjay amit sunita ananya lars sven erik nils anders ingrid astrid magnus".split(/\s+/));
var TITLE_WORDS = /* @__PURE__ */ new Set(["mr", "mrs", "ms", "miss", "dr", "prof", "sir", "mx", "herr", "frau", "mme", "mlle", "sra", "sig"]);
function looksLikePerson(name2) {
  const n3 = name2.trim();
  if (!n3 || /\d/.test(n3)) return false;
  const words = n3.split(/\s+/);
  if (words.length < 2 || words.length > 4) return false;
  if (TITLE_WORDS.has(words[0].toLowerCase().replace(/\.$/, "")) && new RegExp("^\\p{Lu}", "u").test(words[1])) return true;
  if (/^(?:jr|sr|ii|iii|phd|md)\.?$/i.test(words[words.length - 1]) && words.length >= 2) return true;
  return words.every((w) => new RegExp("^\\p{Lu}[\\p{L}'\u2019.-]*$", "u").test(w)) && GIVEN.has(words[0].toLowerCase().replace(/[^\p{L}]/gu, ""));
}
var STOP_TERMS = /* @__PURE__ */ new Set(["scope", "purpose", "definition", "definitions", "responsibility", "responsibilities", "general", "overview", "introduction", "references", "reference", "procedure", "procedures", "note", "notes", "example", "examples", "summary", "contents", "appendix", "revision", "history", "abbreviations", "abbreviation", "terms", "term", "description", "details", "status", "owner", "author", "date", "version", "title", "page", "section", "table", "figure", "yes", "no", "none", "n/a", "tbd", "step", "steps", "warning", "caution", "important", "see", "required", "optional"]);
var FIELD_LABELS = /^(?:author|authors|owner|approved(?: by)?|prepared(?: by)?|reviewed(?: by)?|issued(?: by)?|checked(?: by)?|signed(?: by)?|signature|department|dept|revision|rev|version|date|effective(?: date)?|review(?: date)?|status|document(?: no\.?| number| id)?|doc(?: no\.?| number| id)?|classification|class|contact|phone|tel|email|e-mail|title|subject|distribution|supersedes|page|pages|copy|location|site|name)$/i;
var PEOPLE_SECTION = /(?:contact|team|staff|people|personnel|author|approv|signature|sign-?off|revision history|distribution|owner|committee|attendee|reviewer|prepared by|issued by)/i;
var GLOSSARY_SECTION = /(?:glossar|definition|terminology|abbreviation|acronym|terms)/i;
var FUNCTION_WORDS = /* @__PURE__ */ new Set(["of", "and", "the", "for", "per", "to", "in", "on", "a", "an", "by", "with", "or", "de", "la", "des", "du", "von", "der", "und", "fur", "f\xFCr"]);
var NOT_A_SUBJECT = /* @__PURE__ */ new Set(["this", "that", "it", "which", "what", "there", "these", "those", "here", "where", "when", "who", "he", "she", "they", "we", "you", "i", "also", "if", "then", "thus", "however", "therefore", "note", "because", "as", "while", "and", "but", "or", "so", "each", "any", "all", "some", "no", "one"]);
var ARTICLES = /* @__PURE__ */ new Set(["a", "an", "the"]);
var ENDS_CUT = /* @__PURE__ */ new Set(["of", "and", "the", "for", "to", "in", "on", "by", "with", "or", "per", "from", "at", "as", "is", "are"]);
var PRONOUN_START = /* @__PURE__ */ new Set(["this", "that", "these", "those", "its", "our", "your", "their", "my", "his", "her", "there", "here", "it", "they", "we", "you"]);
var LOWER_FUNCTION_START = /* @__PURE__ */ new Set(["of", "and", "or", "for", "to", "in", "on", "by", "with", "from", "at", "as", "if", "when", "while", "since", "because", "although", "unless", "until", "than", "then", "not", "is", "are", "was", "were", "be", "been", "into", "per", "after", "before", "about", "but", "so"]);
var PARTICIPLE_PREP = /* @__PURE__ */ new Set(["from", "to", "in", "on", "at", "by", "with", "since", "until", "after", "before", "for", "under", "over", "between", "as", "than", "into", "when", "if", "during"]);
var AUX_WORDS = /* @__PURE__ */ new Set(["is", "are", "was", "were", "has", "have", "had", "will", "would", "can", "could", "should", "must", "shall", "does", "did"]);
var DETERMINER_AFTER_VERB = /* @__PURE__ */ new Set(["the", "a", "an", "all", "each", "every", "any", "your", "this", "that", "these", "those", "it", "them", "to", "if", "both", "at", "in", "on", "with", "before", "after", "for", "only", "no", "not", "out", "up", "off"]);
var UNAMBIGUOUS_VERBS = new Set("enable disable use click select enter go make create add remove delete install configure ensure verify apply paste choose pick download upload submit avoid do dont never always keep follow wait try execute invoke specify provide replace navigate visit refer consult include exclude isolate confirm collect ask tell remember please let deploy".split(/\s+/));
var ROLE_WORDS = /* @__PURE__ */ new Set(["lead", "leader", "manager", "supervisor", "operator", "engineer", "inspector", "technician", "officer", "director", "coordinator", "administrator", "approver", "reviewer", "auditor", "specialist", "analyst", "foreman", "superintendent", "planner", "buyer", "clerk", "representative", "assistant", "associate", "executive"]);
var ROLE_QUALIFIERS = /* @__PURE__ */ new Set(["shift", "quality", "production", "maintenance", "safety", "team", "line", "project", "plant", "site", "area", "department", "process", "senior", "junior", "chief", "general", "assistant", "deputy", "operations", "warehouse", "engineering", "manufacturing", "inspection", "material", "materials", "supply", "customer", "account", "sales", "press", "machine", "floor", "lead", "group", "unit", "section", "division", "program", "programme", "product", "test", "laboratory", "lab", "document", "compliance", "training", "health", "environment"]);
var DOCUMENT_KINDS = /* @__PURE__ */ new Set(["work instruction", "standard operating procedure", "sop", "procedure", "policy", "form", "record", "manual", "specification", "checklist", "template", "instruction", "guideline", "job aid", "work order", "handbook", "report", "plan", "memo", "protocol", "quality manual", "quality policy"]);
var PROCESS_FAMILY = /* @__PURE__ */ new Set(["process", "processes", "family", "families"]);
function termNameProblem(name2) {
  const words = name2.split(/\s+/).filter(Boolean);
  if (!words.length) return "empty";
  const w0 = words[0];
  const k0 = w0.toLowerCase();
  const last = words[words.length - 1].toLowerCase();
  if (ARTICLES.has(k0)) return "starts with an article";
  if (PRONOUN_START.has(k0)) return "starts with a pronoun or a demonstrative";
  if (new RegExp("^\\p{Ll}", "u").test(w0) && LOWER_FUNCTION_START.has(k0)) return "starts with a lower-case function word";
  if (words.length >= 2 && new RegExp("^\\p{L}{2,}ed$", "iu").test(w0) && PARTICIPLE_PREP.has(words[1].toLowerCase())) return "a piece of a sentence";
  if (words.length >= 3 && words.slice(1).some((x) => AUX_WORDS.has(x.toLowerCase()))) return "a piece of a sentence";
  if (words.length >= 2 && ENDS_CUT.has(last)) return "cut off at a function word";
  if (words.length >= 2 && IMPERATIVE.has(k0)) {
    if (DETERMINER_AFTER_VERB.has(words[1].toLowerCase())) return "an imperative phrase";
    if (UNAMBIGUOUS_VERBS.has(k0)) return "starts with a verb";
  }
  return void 0;
}
function weakNameProblem(name2) {
  const words = name2.split(/\s+/).filter(Boolean);
  if (!words.length) return void 0;
  const lw = words.map((x) => x.toLowerCase());
  const last = lw[lw.length - 1];
  if (ROLE_WORDS.has(last) && lw.slice(0, -1).every((x) => ROLE_QUALIFIERS.has(x))) return "the name of a role";
  const kind = lw.join(" ");
  if (DOCUMENT_KINDS.has(kind) || DOCUMENT_KINDS.has(kind.replace(/^(?:controlled|quality)\s+/, "")) || DOCUMENT_KINDS.has(kind.replace(/s$/, ""))) return "the name of a kind of document";
  if (words.length >= 2 && PROCESS_FAMILY.has(last)) return "the name of a process family";
  return void 0;
}
var okTerm = (name2, weakOk = false) => {
  if (name2.length < 2 || name2.length > 60) return false;
  const words = name2.split(/\s+/);
  if (words.length > 6) return false;
  if (!new RegExp("\\p{L}", "u").test(name2)) return false;
  const k = name2.toLowerCase();
  if (STOP_TERMS.has(k) || FIELD_LABELS.test(name2)) return false;
  if (looksLikePerson(name2)) return false;
  if (termNameProblem(name2)) return false;
  if (!weakOk && weakNameProblem(name2)) return false;
  return true;
};
var lineAt = (text2, pos) => {
  const a = text2.lastIndexOf("\n", pos - 1) + 1;
  const b = text2.indexOf("\n", pos);
  return { start: a, end: b < 0 ? text2.length : b };
};
var IMPERATIVE = new Set("run set enable disable use see open close click select press type enter go check make create add remove delete install start stop build configure ensure verify apply copy paste save load call read write edit choose pick turn switch update refresh reset restart download upload send submit review note avoid do don't dont never always keep follow wait try test execute invoke pass specify provide replace move change define list toggle tick navigate visit refer consult contact insert launch register sign log include exclude mark fill attach print export import clean wipe lock tag isolate confirm record collect measure ask take put get give find look write commit push pull merge deploy publish tell make sure remember please let if when once after before to".split(/\s+/));
var NOUN_FOLLOW = /* @__PURE__ */ new Set(["of", "for", "that", "which", "used", "is", "are", "was"]);
function isInstruction(rest) {
  const w = rest.trim().toLowerCase().replace(/^[("'“*_`\s]+/, "").split(/[\s,;:]+/).filter(Boolean);
  if (!w.length) return false;
  return IMPERATIVE.has(w[0].replace(/[.!?]+$/, "")) && !NOUN_FOLLOW.has(w[1] ?? "");
}
var STRONG_START = /^(?:(?:means|denotes|describes|represents)\b|(?:is|are)\s+(?:a|an|the)\b|(?:is|are)\s+defined\s+as\b|refers?\s+to\b|stands?\s+for\b)/i;
var ARTICLE_START = /^(?:a|an|the)\s/i;
function definitionCue(name2, rest) {
  const t = rest.trim().replace(/^[("'“*_`\s]+/, "");
  if (isInstruction(t)) return void 0;
  if (STRONG_START.test(t)) return "strong";
  if (/^[A-Z][A-Z0-9/.&-]{1,11}$/.test(name2)) {
    const words = t.replace(/[^\p{L}\p{N}'’\s/-]+/gu, " ").split(/\s+/).filter(Boolean);
    const want = name2.replace(/[^A-Z0-9]/g, "");
    for (let n3 = Math.max(1, want.length - 1); n3 <= Math.min(words.length, want.length + 3); n3++) {
      const c = words.slice(0, n3);
      if (c.map((x) => x[0].toUpperCase()).join("") === want || c.filter((x) => !FUNCTION_WORDS.has(x.toLowerCase())).map((x) => x[0].toUpperCase()).join("") === want) return "strong";
    }
  }
  return ARTICLE_START.test(t) ? "article" : void 0;
}
var STATE_START = /* @__PURE__ */ new Set(["only", "also", "shown", "displayed", "visible", "hidden", "enabled", "disabled", "optional", "required", "default", "defaults", "yes", "no", "true", "false", "none", "off", "on", "not", "if", "when", "per", "see", "as", "currently", "always", "never", "otherwise", "unless", "except"]);
var startsWithState = (rest) => STATE_START.has(rest.trim().toLowerCase().replace(/^[("'“*_`\s]+/, "").split(/[\s,;:]+/)[0] ?? "");
var isClause = (rest) => rest.trim().split(/\s+/).filter(Boolean).length >= 3 && !isInstruction(rest);
var isConstantLike = (name2) => /^[A-Z][A-Z0-9_]{5,}$/.test(name2);
function labelIsDefinition(name2, rest, glossary) {
  const cue = definitionCue(name2, rest);
  const one = !/\s/.test(name2);
  if (isConstantLike(name2) && cue !== "strong") return false;
  if (glossary) {
    if (isInstruction(rest) || cue === void 0 && startsWithState(rest)) return false;
    return !one || cue !== void 0 || isClause(rest);
  }
  return cue === "strong" || cue === "article" && !one;
}
function boldLabels(text2, inPeopleSection, glossary, out) {
  if (inPeopleSection) return;
  const rules = [
    /^[ \t]*(?:[-*+][ \t]+|\d{1,3}[.)][ \t]+)?(?:\*\*|__)([^*_\n]{2,60}?)(?:\*\*|__)[ \t]*[:：][ \t]*(?=\S)/gm,
    /^[ \t]*(?:[-*+][ \t]+|\d{1,3}[.)][ \t]+)?(?:\*\*|__)([^*_\n]{2,60}?)[ \t]*[:：](?:\*\*|__)[ \t]*(?=\S)/gm
  ];
  for (const rx of rules) for (const m of text2.matchAll(rx)) {
    const name2 = cleanName(m[1] ?? "");
    const rest = text2.slice((m.index ?? 0) + m[0].length, lineAt(text2, (m.index ?? 0) + m[0].length).end);
    if (rest.trim().length < 12 || !okTerm(name2, glossary || definitionCue(name2, rest) === "strong")) continue;
    if (!labelIsDefinition(name2, rest, glossary)) continue;
    out.push({ kind: "term", name: name2, pos: m.index ?? 0, def: true });
  }
}
function abbreviations(text2, out) {
  for (const m of text2.matchAll(/\(([A-Z][A-Z0-9]{1,9})\)/g)) {
    const abbr = m[1];
    const before = text2.slice(Math.max(0, (m.index ?? 0) - 90), m.index ?? 0);
    const words = before.replace(/[^\p{L}\p{N}'’\s/-]+/gu, " ").split(/\s+/).filter(Boolean);
    if (words.length < 2) continue;
    for (let n3 = abbr.length; n3 <= Math.min(words.length, abbr.length + 3); n3++) {
      const cand = words.slice(-n3);
      const sig = cand.filter((w) => !FUNCTION_WORDS.has(w.toLowerCase())).map((w) => w[0].toUpperCase()).join("");
      const sigAll = cand.map((w) => w[0].toUpperCase()).join("");
      if ((sig === abbr || sigAll === abbr) && !FUNCTION_WORDS.has(cand[0].toLowerCase())) {
        const name2 = cleanName(cand.join(" "));
        if (okTerm(name2, true)) out.push({ kind: "term", name: name2, aliases: [abbr], pos: m.index ?? 0, def: true });
        break;
      }
    }
  }
}
function splitRow(line) {
  const t = line.trim();
  if (!t.startsWith("|") || t.length < 3) return null;
  return t.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}
var isSeparatorRow = (cells) => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
var plainCell = (c) => cleanName(c.replace(/<br\s*\/?>/gi, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, ""));
function glossaryTables(text2, glossary, out) {
  const lines = text2.split("\n");
  let abbrCol = false;
  let termCol = false;
  let pos = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const here = pos;
    pos += line.length + 1;
    const cells = splitRow(line);
    if (!cells) {
      abbrCol = false;
      termCol = false;
      continue;
    }
    const next = i + 1 < lines.length ? splitRow(lines[i + 1]) : null;
    if (next && isSeparatorRow(next) && !isSeparatorRow(cells)) {
      const h = (cells[0] ?? "").toLowerCase();
      abbrCol = /^(?:abbreviation|acronym|abbr\.?)s?$/.test(h);
      const h2 = (cells[1] ?? "").toLowerCase();
      termCol = /^(?:term|word|keyword)s?$/.test(h) || h === "name" && /^(?:definition|meaning|explanation)s?$/.test(h2) || abbrCol;
      continue;
    }
    if (isSeparatorRow(cells) || cells.length < 2) continue;
    if (!termCol && !glossary) continue;
    const first = plainCell(cells[0]);
    const second = plainCell(cells[1]);
    if (abbrCol && /^[A-Z][A-Z0-9/.&-]{1,11}$/.test(first) && second && second.split(/\s+/).length <= 8) {
      if (okTerm(second, true)) out.push({ kind: "term", name: second, aliases: [first], pos: here, def: true });
    } else if (okTerm(first, true) && second.length >= 8 && !(isConstantLike(first) && definitionCue(first, second) !== "strong") && (definitionCue(first, second) !== void 0 || !startsWithState(second) && (/\s/.test(first) || isClause(second)))) out.push({ kind: "term", name: first, pos: here, def: true });
  }
}
function means(text2, out) {
  const verb = "(?:means|shall mean|is defined as|are defined as|is the term for)";
  for (const m of text2.matchAll(new RegExp(`["\u201C]([\\p{L}][\\p{L}\\p{N} '\u2019/-]{1,50}?)["\u201D]\\s+${verb}\\b`, "gu"))) {
    const name2 = cleanName(m[1]);
    if (okTerm(name2, true)) out.push({ kind: "term", name: name2, pos: m.index ?? 0, def: true });
  }
  for (const m of text2.matchAll(new RegExp(`(?:^|[.!?]\\s+|\\n)(?:\\*\\*|__)?(\\p{Lu}[\\p{L}\\p{N}'\u2019/-]*(?:[ \\t]+[\\p{L}\\p{N}'\u2019/-]+){0,4}?)(?:\\*\\*|__)?[ \\t]+${verb}\\b`, "gu"))) {
    const name2 = cleanName(m[1]);
    if (NOT_A_SUBJECT.has(name2.split(/\s+/)[0].toLowerCase()) || /^(?:the|a|an)\s/i.test(name2) || !okTerm(name2, true)) continue;
    out.push({ kind: "term", name: name2, pos: (m.index ?? 0) + m[0].indexOf(m[1]), def: true });
  }
}
function plainDefinitions(text2, out) {
  for (const m of text2.matchAll(new RegExp("^[ \\t]*(?:[-*+][ \\t]+)?(\\p{Lu}[^:\\n|]{1,50}?)[ \\t]*[:\u2013\u2014][ \\t]+(\\S[^\\n]{10,})$", "gmu"))) {
    const raw = m[1].replace(/[*_`]/g, "");
    if (firstOpenBracket(raw) >= 0) continue;
    const name2 = cleanName(raw);
    if (okTerm(name2, true) && !/^(?:https?|mailto|see|note|example)$/i.test(name2) && labelIsDefinition(name2, m[2], true)) out.push({ kind: "term", name: name2, pos: m.index ?? 0, def: true });
  }
}
var blankLinkTargets = (text2) => text2.replace(/\]\(([^)\n]{0,300})\)/g, (m) => "](" + " ".repeat(m.length - 3) + ")");
var HEADING_LINE = /^(?:#{1,6}|={1,6})\s+(.*\S)\s*#*\s*$/;
var SECTION_REF = /\b(?:see|per|refer(?:ring)?\s+to|in\s+accordance\s+with|as\s+(?:per|described\s+in)|according\s+to)\s+(?:also\s+)?(?:the\s+)?(?:section|clause|paragraph|§)\s*(\d{1,3}(?:\.\d{1,3}){0,4})\b(?!\s+of\b)/gi;
var LINK = /\[([^\]\n]{0,200})\]\(\s*<?([^)\s>]{1,300})>?(?:\s+"[^"\n]*")?\s*\)/g;
function makeMatchers(s) {
  return { heads: /* @__PURE__ */ new Map(), runners: s.patterns.map((p) => ({ kind: p.kind, builtin: p.builtin, ...p.weak ? { weak: true } : {}, runner: p.builtin ? directRunner(p.source, p.flags) : guardedRunner(p.source, p.flags) })) };
}
function headingNumber(heading, m, timeouts) {
  const name2 = cleanName(joinSpaced(heading));
  if (!name2) return null;
  const memo4 = m.heads;
  if (memo4?.has(name2)) return memo4.get(name2);
  let best = null;
  m.runners.forEach((p, idx) => {
    if (p.kind !== "document") return;
    if (best && !best[2] && p.weak) return;
    const res = p.runner.run(name2);
    if (res === "timeout") {
      timeouts.add(idx);
      return;
    }
    for (const h of res) {
      const raw = h.group ?? h.text;
      const at = h.group !== void 0 ? h.index + Math.max(0, h.text.indexOf(h.group)) : h.index;
      if (at !== 0) continue;
      const rest = name2.slice(raw.length).replace(/^[\s:–—.\-|)]+/, "");
      if (rest.split(/\s+/).filter(Boolean).length > 12) continue;
      const num2 = cleanName(raw);
      if (!num2) continue;
      if (!best || best[2] && !p.weak) best = p.weak ? [name2, identKey(num2), true] : [name2, identKey(num2)];
    }
  });
  memo4?.set(name2, best);
  return best;
}
function extractChunk(c, key, m, timeouts) {
  const trail = c.heading ? c.heading.split(" \u203A ").filter(Boolean) : [];
  const text2 = c.text;
  const found = [];
  const peopleSection = trail.some((h) => PEOPLE_SECTION.test(h));
  const glossary = trail.some((h) => GLOSSARY_SECTION.test(h));
  boldLabels(text2, peopleSection, glossary, found);
  abbreviations(text2, found);
  glossaryTables(text2, glossary && !peopleSection, found);
  means(text2, found);
  if (glossary && !peopleSection) plainDefinitions(text2, found);
  const scan = blankLinkTargets(text2);
  const claimed = [];
  const free = (a, b) => claimed.every(([x, y]) => b <= x || a >= y);
  m.runners.forEach((p, idx) => {
    const res = p.runner.run(scan);
    if (res === "timeout") {
      timeouts.add(idx);
      return;
    }
    for (const h of res) {
      const raw = h.group ?? h.text;
      const at = h.group !== void 0 ? h.index + Math.max(0, h.text.indexOf(h.group)) : h.index;
      const end = at + raw.length;
      if (!free(at, end)) continue;
      let name2 = cleanName(raw);
      if (!name2) continue;
      if (p.kind === "standard") name2 = standardName(name2);
      if (p.builtin && p.kind === "part" && !/\d/.test(name2)) continue;
      if (!p.builtin && looksLikePerson(name2)) continue;
      claimed.push([at, end]);
      found.push({ kind: p.kind, name: name2, pos: at, ...p.weak ? { w: true } : {} });
    }
  });
  found.sort((a, b) => a.pos - b.pos);
  const refs = [];
  for (const m2 of text2.matchAll(LINK)) {
    const t = (m2[2] ?? "").trim();
    if (!t || t.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(t) || t.startsWith("//")) continue;
    refs.push({ type: "link", target: t, pos: m2.index ?? 0 });
  }
  for (const m2 of scan.matchAll(SECTION_REF)) refs.push({ type: "section", number: m2[1], pos: m2.index ?? 0 });
  const firstLine = text2.slice(0, text2.indexOf("\n") < 0 ? text2.length : text2.indexOf("\n")).trim();
  const hm = HEADING_LINE.exec(firstLine);
  const hn = [];
  for (const h of trail) {
    const x = headingNumber(h, m, timeouts);
    if (x) hn.push(x);
  }
  return { k: key, t: trail, s: c.start, e: c.end, f: found, r: refs, ...hm ? { hl: cleanName(hm[1]).slice(0, 120) } : {}, ...hn.length ? { hn } : {} };
}
var OWN_NUMBER_LABEL = /\b(?:(?:document|doc)\.?\s*(?:control\s*)?(?:no\.?|nr\.?|number|num\.?|id|code|ident(?:ifier)?|ref(?:erence)?\.?|#)|(?:procedure|policy|form|instruction|specification|record|sop|work instruction|wi)\.?\s*(?:no\.?|nr\.?|number|id|code|#))\s*[:|=#.-]?\s*([^\n]{2,40})/i;
function ownNumbers(rel, firstHeading, head, m) {
  const docRunners = m.runners.filter((p) => p.kind === "document" && !p.weak);
  const out = [];
  const stem = rel.split("/").pop().replace(/\.[^.]+$/, "");
  const titleLine = head.split("\n").map((l) => l.replace(/^\s*#{1,6}\s+/, "").replace(/[*_`]/g, "").trim()).find((l) => l.length > 0) ?? "";
  const title = titleLine.length <= 100 ? titleLine : "";
  const where = [stem.replace(/[_.]+/g, " ").replace(new RegExp("-(?=\\p{L})", "gu"), " "), firstHeading, (OWN_NUMBER_LABEL.exec(head) ?? [])[1] ?? "", title];
  where.forEach((text2, i) => {
    if (!text2 || out.length) return;
    for (const p of docRunners) {
      const res = p.runner.run(text2);
      if (res === "timeout") continue;
      for (const h of res) {
        if (i === 3) {
          const at = h.group !== void 0 ? h.index + Math.max(0, h.text.indexOf(h.group)) : h.index;
          const raw = h.group ?? h.text;
          const atStart = /^[\s([]*$/.test(text2.slice(0, at));
          const atEnd = /[-–—:|([]\s*$/.test(text2.slice(0, at)) && /^[\s)\]]*$/.test(text2.slice(at + raw.length));
          if (!atStart && !atEnd) continue;
        }
        const n3 = cleanName(h.group ?? h.text);
        if (n3) out.push(identKey(n3));
      }
    }
    if (!out.length && i === 2) {
      const lab = LABEL_NUMBER.exec(text2);
      if (lab && !STD_BODY.test(lab[1])) out.push(identKey(`${lab[1]}-${lab[2]}`));
    }
  });
  return [...new Set(out)];
}
var LABEL_NUMBER = /^\s*([A-Za-z]{2,5})[ _\u00a0-]?(\d{2,6}(?:-\d{1,3})?)(?![\w-])/;
var STD_BODY = /^(?:ISO|IEC|ASTM|ASME|ANSI|DIN|EN|BS|IEEE|NFPA|SAE|API|AWS|OSHA|UL|HTTP|UTF|COVID|RFC|ISBN)$/i;
function weakOwnNumbers(rel, firstHeading) {
  const stem = rel.split("/").pop().replace(/\.[^.]+$/, "").replace(/[_.]+/g, " ");
  const out = [];
  const rx = /(?<![\p{L}\p{N}])([A-Za-z]{2,5})[ \u00a0-](\d{2,6}(?:-\d{1,3})?)(?![\p{L}\p{N}])(?!-\d)/gu;
  for (const text2 of [stem, firstHeading]) for (const h of text2.matchAll(rx)) {
    if (STD_BODY.test(h[1])) continue;
    out.push(identKey(`${h[1]}-${h[2]}`));
  }
  return [...new Set(out)];
}
var LETTER_TOKEN = new RegExp(`^([("'\u201C\u2018\xAB[{]*)(\\p{L})([)"\u201D\u2019'\xBB\\]}:;,.!?]*)$`, "u");
function joinSpaced(raw) {
  const parts = raw.split(/(\s+)/);
  const out = [];
  let i = 0;
  while (i < parts.length) {
    const first = i % 2 === 0 ? LETTER_TOKEN.exec(parts[i]) : null;
    if (!first) {
      out.push(parts[i]);
      i++;
      continue;
    }
    const toks = [first];
    const gaps = [];
    let j = i;
    while (!toks[toks.length - 1][3] && j + 2 < parts.length) {
      const nx = LETTER_TOKEN.exec(parts[j + 2]);
      if (!nx || nx[1]) break;
      toks.push(nx);
      gaps.push(parts[j + 1]);
      j += 2;
    }
    if (toks.length < 3) {
      out.push(parts[i]);
      i++;
      continue;
    }
    const d = Math.min(...gaps.map((g) => g.length));
    const cut2 = gaps.map((g) => g.length >= d + 2);
    const stretches = [];
    let from = 0;
    cut2.forEach((c, k) => {
      if (c) {
        stretches.push([from, k + 1]);
        from = k + 1;
      }
    });
    stretches.push([from, toks.length]);
    for (const [a, b] of stretches) {
      let segStart = a;
      for (let g = a; g < b - 1; g++) {
        if (gaps[g].length !== d + 1) continue;
        const left = g - segStart + 1;
        const right = b - (g + 1);
        if (left >= 3 && (right >= 3 || right === 1) || right >= 3 && left === 1) {
          cut2[g] = true;
          segStart = g + 1;
        }
      }
    }
    let w = toks[0][1] + toks[0][2];
    for (let k = 1; k < toks.length; k++) w += (cut2[k - 1] ? " " : "") + toks[k][2];
    out.push(w + toks[toks.length - 1][3]);
    i = j + 1;
  }
  return out.join("");
}
var MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
var DATE_ONLY = new RegExp(`^(?:(?:date|effective(?: date)?|issued|issue date|revised|revision date|printed|last (?:updated|revised))\\s*[:\\-]?\\s*)?(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\.?,?\\s+\\d{2,4}|${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{2,4}|${MONTH}\\.?\\s+\\d{4})$`, "i");
var PAGE_OF = /(?<![\p{L}\p{N}])(?:page|pg|p)\.?\s*\d+\s*(?:of|\/|\\)\s*\d+(?![\p{L}\p{N}])/iu;
var PAGE_ONLY = /^(?:page|pg|p)\.?\s*\d+$/i;
var REV_ONLY = /^rev(?:ision)?\.?\s*[:#]?\s*[A-Za-z0-9]{1,3}(?:\.\d{1,2})?(?:\s*[,;|]?\s*(?:(?:page|pg)\b.*|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}))?$/i;
function isRunningLine(name2) {
  const t = name2.trim();
  if (!t) return false;
  return PAGE_OF.test(t) || PAGE_ONLY.test(t) || REV_ONLY.test(t) || DATE_ONLY.test(t);
}
var foldText = (s) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// src/graphQuery.ts
var VIEW_HIT_NODES = 24;
var VIEW_NEIGHBOURS = 16;
var VIEW_EDGES = 60;
var VIEW_RELATED = 8;
var ENTITY_EDGES = 40;
var ENTITY_PASSAGES = 20;
var ENTITY_DOCUMENTS = 20;
var KIND_PRIORITY = { references: 3, related_to: 2, part_of: 1 };
function graphLibraries(cfg, env, corpora = cfg.corpora) {
  const out = [];
  for (const c of corpora) {
    const r = resolveGraph(cfg, c, env);
    if (r.kind === "on") out.push({ c, key: r.s.key });
  }
  return out;
}
var graphActive = (cfg, env = process.env) => graphLibraries(cfg, env).length > 0;
var loadedMemo = /* @__PURE__ */ new WeakMap();
function prepare(c, g) {
  let m = loadedMemo.get(g);
  if (!m) {
    const chunkEnts = /* @__PURE__ */ new Map();
    const adj = /* @__PURE__ */ new Map();
    const byName = /* @__PURE__ */ new Map();
    for (const [id, keys] of Object.entries(g.mentions)) for (const k of keys) {
      const l = chunkEnts.get(k);
      if (l) l.push(id);
      else chunkEnts.set(k, [id]);
    }
    for (const r of g.relations) {
      for (const end of [r.src, r.dst]) {
        const l = adj.get(end);
        if (l) l.push(r);
        else adj.set(end, [r]);
      }
    }
    const add = (n3, id) => {
      for (const k of /* @__PURE__ */ new Set([termKey(n3), identKey(n3).toLowerCase()])) {
        if (!k) continue;
        const l = byName.get(k);
        if (l) {
          if (!l.includes(id)) l.push(id);
        } else byName.set(k, [id]);
      }
    };
    for (const [id, e] of Object.entries(g.entities)) {
      add(e.name, id);
      for (const a of e.aliases ?? []) add(a, id);
    }
    const byPath = /* @__PURE__ */ new Map();
    const byFile = /* @__PURE__ */ new Map();
    const docEnt = /* @__PURE__ */ new Map();
    const put = (mp, k, i) => {
      const l = mp.get(k);
      if (l) {
        if (!l.includes(i)) l.push(i);
      } else mp.set(k, [i]);
    };
    g.documents.forEach((d, i) => {
      for (const rel of [d.rel, ...d.copies ?? []]) {
        const lc = String(rel).toLowerCase();
        put(byPath, lc, i);
        put(byFile, lc.split("/").pop(), i);
      }
    });
    for (const [id, e] of Object.entries(g.entities)) if (typeof e.doc === "number") docEnt.set(e.doc, id);
    m = { chunkEnts, adj, byName, byPath, byFile, docEnt };
    loadedMemo.set(g, m);
  }
  return { c, g, ...m };
}
var text = (s, max = 160) => typeof s === "string" ? oneLine(s, max) : "";
var nodeOf = (L, id, hit) => {
  const e = L.g.entities[id];
  return e ? { id, kind: text(e.kind, 40), name: text(e.name, 100), mentions: e.n, ...hit ? { hit: true } : {} } : null;
};
var docOf = (L, di, shared) => {
  const d = L.g.documents[di];
  if (!d) return null;
  return { id: `${L.c.id}:${text(d.rel, 300)}`, title: text(d.title, 120), kind: text(d.ext, 20), drivePath: text(d.rel, 300), ...shared !== void 0 ? { shared } : {}, ...Array.isArray(d.copies) && d.copies.length ? { copies: d.copies.slice(0, 8).map((x) => text(x, 300)) } : {} };
};
function documentsNamed(L, q) {
  const clean = q.trim().replace(/\\/g, "/");
  if (!clean) return [];
  const tries = [path15.posix.normalize(clean.replace(/^\.\//, ""))];
  if (path15.posix.isAbsolute(clean)) for (const root of L.c.paths) {
    const r = path15.posix.normalize(String(root).replace(/\\/g, "/")).replace(/\/+$/, "");
    if (r && clean.toLowerCase().startsWith(r.toLowerCase() + "/")) tries.push(clean.slice(r.length + 1));
  }
  for (const t of tries) {
    const hit = L.byPath.get(t.toLowerCase());
    if (hit?.length) return hit;
  }
  if (!clean.includes("/")) return L.byFile.get(clean.toLowerCase()) ?? [];
  return [];
}
var edgeOf = (r) => ({ src: r.src, dst: r.dst, kind: text(r.kind, 30), weight: r.weight, ...r.evidence ? { evidence: text(r.evidence, 160) } : {} });
var edgeRank = (a, b) => (KIND_PRIORITY[b.kind] ?? 0) - (KIND_PRIORITY[a.kind] ?? 0) || b.weight - a.weight || (a.id < b.id ? -1 : 1);
function stateNote(c, g, settingsKey) {
  if (!g) return `${c.id} has no entity graph yet: run nexus-librarian index ${c.id}.`;
  if (g.rulesVersion !== GRAPH_RULES_VERSION || g.settingsKey !== settingsKey) return `the entity graph of ${c.id} was made with other rules or settings: run nexus-librarian index ${c.id} to make it again.`;
  return void 0;
}
function viewFor(L, keys, selfDocs) {
  const hitIds = /* @__PURE__ */ new Map();
  for (const k of keys) for (const id of L.chunkEnts.get(k) ?? []) hitIds.set(id, (hitIds.get(id) ?? 0) + 1);
  const ranked = [...hitIds.keys()].filter((id) => L.g.entities[id]).sort((a, b) => {
    const ea = L.g.entities[a];
    const eb = L.g.entities[b];
    return Number(ea.kind === "topic") - Number(eb.kind === "topic") || hitIds.get(b) - hitIds.get(a) || eb.n - ea.n || (a < b ? -1 : 1);
  }).slice(0, VIEW_HIT_NODES);
  const nodeIds = new Set(ranked);
  const hit = new Set(ranked);
  const cand = [];
  const seen = /* @__PURE__ */ new Set();
  for (const id of ranked) for (const r of L.adj.get(id) ?? []) if (!seen.has(r.id)) {
    seen.add(r.id);
    cand.push(r);
  }
  cand.sort(edgeRank);
  const edges = [];
  let extra = 0;
  for (const r of cand) {
    if (edges.length >= VIEW_EDGES) break;
    const need = [r.src, r.dst].filter((x) => !nodeIds.has(x) && L.g.entities[x]);
    if (need.length && extra + need.length > VIEW_NEIGHBOURS) continue;
    if (![r.src, r.dst].every((x) => L.g.entities[x])) continue;
    for (const x of need) {
      nodeIds.add(x);
      extra++;
    }
    edges.push(r);
  }
  const nodes = [...nodeIds].map((id) => nodeOf(L, id, hit.has(id))).filter((n3) => !!n3);
  const shared = /* @__PURE__ */ new Map();
  for (const id of ranked) {
    const e = L.g.entities[id];
    if (e.kind === "topic") continue;
    for (const k of L.g.mentions[id] ?? []) {
      const di = L.g.chunks[k]?.[0];
      if (di !== void 0 && !selfDocs.has(di)) (shared.get(di) ?? shared.set(di, /* @__PURE__ */ new Set()).get(di)).add(id);
    }
    if (e.doc !== void 0 && !selfDocs.has(e.doc)) (shared.get(e.doc) ?? shared.set(e.doc, /* @__PURE__ */ new Set()).get(e.doc)).add(id);
  }
  const related = [...shared.entries()].map(([di, s]) => ({ di, n: s.size })).sort((a, b) => b.n - a.n || (L.g.documents[a.di].rel < L.g.documents[b.di].rel ? -1 : 1)).slice(0, VIEW_RELATED).map((x) => docOf(L, x.di, x.n)).filter((d) => !!d);
  return { graph: { nodes, edges: edges.map(edgeOf) }, related };
}
var lookupMemo = /* @__PURE__ */ new WeakMap();
function keyLookup(c, store, chunks) {
  let m = lookupMemo.get(chunks);
  if (m) return m;
  const keys = chunkKeys(c, store, chunks);
  m = /* @__PURE__ */ new Map();
  chunks.forEach((ch, i) => m.set(`${ch.loc?.src ?? ch.file}|${ch.start}|${ch.end}`, keys[i]));
  lookupMemo.set(chunks, m);
  return m;
}
function graphForHits(cfg, store, env, hits, searched) {
  const libs = graphLibraries(cfg, env, cfg.corpora.filter((c) => searched.includes(c.id)));
  if (!libs.length) return null;
  const nodes = [];
  const edges = [];
  const related = [];
  const notes = [];
  for (const { c, key } of libs) {
    const g = loadGraphFile(store, c.id);
    const n3 = stateNote(c, g, key);
    if (n3) notes.push(n3);
    if (!g) continue;
    const mine = hits.filter((h) => h.corpus === c.id);
    if (!mine.length) continue;
    let idx;
    try {
      idx = buildIndex(c, store);
    } catch {
      continue;
    }
    const lookup = keyLookup(c, store, idx.chunks);
    const keys = /* @__PURE__ */ new Set();
    const L = prepare(c, g);
    const selfDocs = /* @__PURE__ */ new Set();
    for (const h of mine) {
      const k = lookup.get(`${h.file}|${h.start}|${h.end}`);
      if (k) keys.add(k);
      const di = g.documents.findIndex((d) => d.rel === h.rel || Array.isArray(d.copies) && d.copies.includes(h.rel));
      if (di >= 0) selfDocs.add(di);
    }
    const v = viewFor(L, keys, selfDocs);
    nodes.push(...v.graph.nodes);
    edges.push(...v.graph.edges);
    related.push(...v.related);
  }
  const keepNodes = nodes.sort((a, b) => Number(!!b.hit) - Number(!!a.hit) || (b.mentions ?? 0) - (a.mentions ?? 0)).slice(0, VIEW_HIT_NODES + VIEW_NEIGHBOURS);
  const ids = new Set(keepNodes.map((x) => x.id));
  return { graph: { nodes: keepNodes, edges: edges.filter((e) => ids.has(e.src) && ids.has(e.dst)).slice(0, VIEW_EDGES) }, related: related.sort((a, b) => (b.shared ?? 0) - (a.shared ?? 0) || (a.id < b.id ? -1 : 1)).slice(0, VIEW_RELATED), ...notes.length ? { note: notes.join(" ") } : {} };
}
var libOfId = (libs, ref) => libs.map((l) => l.c).filter((c) => ref.startsWith(c.id + ":")).sort((a, b) => b.id.length - a.id.length)[0];
function entityOf(cfg, store, env, ref, only) {
  const none = { nodes: [], edges: [], documents: [] };
  const q = String(ref ?? "").trim();
  if (!q || q.length > 300) return none;
  const libs = graphLibraries(cfg, env, cfg.corpora.filter((c) => !only || only.includes(c.id)));
  const loaded = [];
  const notes = [];
  for (const { c, key } of libs) {
    const g = loadGraphFile(store, c.id);
    const n3 = stateNote(c, g, key);
    if (n3) notes.push(n3);
    if (g) loaded.push({ L: prepare(c, g), key });
  }
  const pick = (L2, id2) => Object.prototype.hasOwnProperty.call(L2.g.entities, id2) ? { L: L2, id: id2 } : void 0;
  let found = [];
  const lib = libOfId(libs, q);
  if (lib) {
    const L2 = loaded.find((x) => x.L.c.id === lib.id)?.L;
    const p = L2 && pick(L2, q);
    if (p) found = [p];
  }
  if (!found.length) {
    const k1 = termKey(q);
    const k2 = identKey(q).toLowerCase();
    for (const { L: L2 } of loaded) {
      const ids = /* @__PURE__ */ new Set([...L2.byName.get(k1) ?? [], ...L2.byName.get(k2) ?? []]);
      for (const id2 of [...ids].sort()) found.push({ L: L2, id: id2 });
    }
  }
  if (!found.length) {
    for (const { L: L2 } of loaded) {
      for (const i of documentsNamed(L2, lib && L2.c.id === lib.id ? q.slice(lib.id.length + 1) : q)) {
        const id2 = L2.docEnt.get(i);
        if (id2 && !found.some((f) => f.id === id2)) found.push({ L: L2, id: id2 });
      }
    }
    if (!found.length && lib) for (const { L: L2 } of loaded) for (const i of documentsNamed(L2, q)) {
      const id2 = L2.docEnt.get(i);
      if (id2 && !found.some((f) => f.id === id2)) found.push({ L: L2, id: id2 });
    }
  }
  const note = notes.length ? notes.join(" ") : void 0;
  if (!found.length) return { ...none, ...note ? { note } : {} };
  if (found.length > 1) return { ...none, matches: found.slice(0, 10).map((f) => {
    const e2 = f.L.g.entities[f.id];
    return { id: f.id, kind: text(e2.kind, 40), name: text(e2.name, 100) };
  }), ...note ? { note } : {} };
  const { L, id } = found[0];
  const e = L.g.entities[id];
  const self0 = e;
  const rels = [...L.adj.get(id) ?? []].sort(edgeRank).slice(0, ENTITY_EDGES);
  const nbr = /* @__PURE__ */ new Set();
  for (const r of rels) for (const x of [r.src, r.dst]) if (x !== id) nbr.add(x);
  const nodes = [...nbr].map((x) => nodeOf(L, x, false)).filter((n3) => !!n3);
  const perDoc = /* @__PURE__ */ new Map();
  const passages = [];
  for (const k of L.g.mentions[id] ?? []) {
    const info = L.g.chunks[k];
    if (!info) continue;
    perDoc.set(info[0], (perDoc.get(info[0]) ?? 0) + 1);
    if (passages.length < ENTITY_PASSAGES) {
      const d = docOf(L, info[0]);
      if (d) passages.push({ documentId: d.id, heading: text(info[3], 200), lines: `${info[1]}-${info[2]}` });
    }
  }
  const documentCount = self0.nd ?? perDoc.size;
  const documents = [...perDoc.entries()].sort((a, b) => b[1] - a[1] || (L.g.documents[a[0]].rel < L.g.documents[b[0]].rel ? -1 : 1)).slice(0, ENTITY_DOCUMENTS).map(([di, n3]) => docOf(L, di, n3)).filter((d) => !!d);
  return { entity: { id, kind: text(self0.kind, 40), name: text(self0.name, 100), mentions: self0.n, ...self0.aliases?.length ? { aliases: self0.aliases.map((a) => text(a, 100)) } : {}, library: L.c.id, documentCount }, nodes, edges: rels.map(edgeOf), documents, ...documents.length < documentCount ? { documentsCut: { listed: documents.length, of: documentCount } } : {}, ...passages.length ? { passages } : {}, ...note ? { note } : {} };
}
function relatedOf(cfg, store, env, target, only) {
  const none = { found: false, graph: { nodes: [], edges: [] }, related: [] };
  const q = String(target ?? "").trim();
  if (!q || q.length > 600) return none;
  const libs = graphLibraries(cfg, env, cfg.corpora.filter((c) => !only || only.includes(c.id)));
  const loaded = [];
  const notes = [];
  for (const { c, key } of libs) {
    const g = loadGraphFile(store, c.id);
    const n3 = stateNote(c, g, key);
    if (n3) notes.push(n3);
    if (g) loaded.push({ L: prepare(c, g), key });
  }
  const note = notes.length ? notes.join(" ") : void 0;
  const attempts = [];
  const lib = libOfId(libs, q);
  const lineRx = /^(.*):(\d+)(?:-(\d+))?$/;
  for (const base of [{ lib, rest: lib ? q.slice(lib.id.length + 1) : q }, ...lib ? [{ lib: void 0, rest: q }] : []]) {
    const m = lineRx.exec(base.rest);
    if (m) attempts.push({ ...base.lib ? { lib: base.lib } : {}, rest: m[1], lines: [Number(m[2]), Number(m[3] ?? m[2])] });
    attempts.push({ ...base.lib ? { lib: base.lib } : {}, rest: base.rest });
  }
  const many = [];
  for (const a of attempts) {
    for (const { L } of loaded) {
      if (a.lib && L.c.id !== a.lib.id) continue;
      const hits = documentsNamed(L, a.rest);
      if (hits.length > 1) {
        for (const i of hits) {
          const d2 = docOf(L, i);
          if (d2 && !many.some((x) => x.id === d2.id)) many.push({ id: d2.id, drivePath: d2.drivePath ?? d2.id });
        }
        continue;
      }
      const at = hits[0];
      if (at === void 0) continue;
      const keys = /* @__PURE__ */ new Set();
      for (const [k, info] of Object.entries(L.g.chunks)) if (info[0] === at && (!a.lines || info[1] <= a.lines[1] && info[2] >= a.lines[0])) keys.add(k);
      const v = viewFor(L, keys, /* @__PURE__ */ new Set([at]));
      const d = docOf(L, at);
      return { found: true, target: { library: L.c.id, documentId: d.id, ...a.lines ? { passage: `${a.lines[0]}-${a.lines[1]}` } : {} }, graph: v.graph, related: v.related, ...note ? { note } : {} };
    }
  }
  if (many.length) return { ...none, matches: many.sort((x, y) => x.id < y.id ? -1 : 1).slice(0, 10), ...note ? { note } : {} };
  return { ...none, ...note ? { note } : {} };
}

// src/metaFilter.ts
var ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
var validIso = (s) => {
  const m = ISO.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};
var bad = (m) => new LibrarianError("invalid_argument", m);
var BLANK_TEMPLATE = "blank_template";
function validateMetaFilter(raw, known, where = "filter.meta", dateFields) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw bad(`${where} must be an object that maps a metadata field to the value it must have.`);
  const out = {};
  for (const [name2, v] of Object.entries(raw)) {
    if (name2 === BLANK_TEMPLATE && known.length) {
      const b = typeof v === "boolean" ? v : typeof v === "string" && /^(?:true|false)$/i.test(v.trim()) ? v.trim().toLowerCase() === "true" : void 0;
      if (b === void 0) throw bad(`${where}.${name2} must be true or false.`);
      out[name2] = b;
      continue;
    }
    if (!known.includes(name2)) throw bad(`${where}: unknown metadata field "${name2.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").slice(0, 60)}". Known: ${known.length ? known.join(", ") : "(none: no library has a metadata block)"}.`);
    if (typeof v === "string") {
      if (!v.trim()) throw bad(`${where}.${name2} must not be empty.`);
      out[name2] = v;
    } else if (Array.isArray(v)) {
      if (!v.length) throw bad(`${where}.${name2} is an empty list: leave the field out to not filter on it.`);
      if (v.some((x) => typeof x !== "string" || !x.trim())) throw bad(`${where}.${name2} must be a list of non-empty texts.`);
      out[name2] = [...v];
    } else if (typeof v === "object" && v !== null) {
      if (dateFields && !dateFields.includes(name2)) throw bad(`${where}.${name2}: a { from, to } range is for date fields (${dateFields.join(", ") || "none here"}).`);
      const r = v;
      const range = {};
      for (const k of Object.keys(r)) if (k !== "from" && k !== "to") throw bad(`${where}.${name2}: a range has only "from" and "to".`);
      for (const k of ["from", "to"]) if (r[k] !== void 0) {
        if (typeof r[k] !== "string" || !validIso(r[k])) throw bad(`${where}.${name2}.${k} must be a date written YYYY-MM-DD.`);
        range[k] = r[k];
      }
      if (range.from === void 0 && range.to === void 0) throw bad(`${where}.${name2}: give "from", "to" or both.`);
      if (range.from !== void 0 && range.to !== void 0 && range.from > range.to) throw bad(`${where}.${name2}: "from" is after "to".`);
      out[name2] = range;
    } else throw bad(`${where}.${name2} must be a text, a list of texts or a { from, to } range of dates.`);
  }
  return out;
}
function compileMetaFilter(filter, rm) {
  const rules = [];
  for (const [name2, v] of Object.entries(filter)) {
    if (name2 === BLANK_TEMPLATE && typeof v === "boolean") {
      rules.push({ name: name2, flag: v });
      continue;
    }
    const f = rm.byName.get(name2);
    if (!f) return () => false;
    if (typeof v === "string" || Array.isArray(v)) {
      const set = /* @__PURE__ */ new Set();
      for (const x of typeof v === "string" ? [v] : v) {
        const c = comparable(f, x, rm);
        if (c !== null) set.add(c);
      }
      rules.push({ name: name2, any: set });
    } else {
      if (f.type !== "date" || typeof v === "boolean") return () => false;
      const r = v;
      rules.push({ name: name2, ...r.from !== void 0 ? { from: r.from } : {}, ...r.to !== void 0 ? { to: r.to } : {} });
    }
  }
  return (m) => {
    if (!m) return false;
    for (const r of rules) {
      if (r.flag !== void 0) {
        if (m[r.name] === true !== r.flag) return false;
        continue;
      }
      const raw = m[r.name];
      if (typeof raw !== "string") return false;
      if (r.any) {
        const f = rm.byName.get(r.name);
        const c = comparable(f, raw, rm);
        if (c === null || !r.any.has(c)) return false;
      } else {
        if (r.from !== void 0 && raw < r.from) return false;
        if (r.to !== void 0 && raw > r.to) return false;
      }
    }
    return true;
  };
}
function parseMetaFlags(flags) {
  const out = {};
  for (const f of flags) {
    const i = f.indexOf("=");
    if (i <= 0 || i === f.length - 1) throw new Error(`--meta needs key=value (for example --meta revision=B), got "${f}".`);
    const key = f.slice(0, i).trim();
    const val = f.slice(i + 1).trim();
    const r = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/.exec(val);
    if (r) {
      if (!r[1] && !r[2]) throw new Error(`--meta ${key}: give a date on at least one side of "..".`);
      out[key] = { ...r[1] ? { from: r[1] } : {}, ...r[2] ? { to: r[2] } : {} };
      continue;
    }
    const parts = val.split(",").map((x) => x.trim()).filter(Boolean);
    if (!parts.length) throw new Error(`--meta ${key} has no value.`);
    out[key] = parts.length === 1 ? parts[0] : parts;
  }
  return out;
}

// src/library.ts
import fs11 from "node:fs";
import path16 from "node:path";
var canon = (p) => {
  try {
    return fs11.realpathSync(p);
  } catch {
    return path16.resolve(p);
  }
};
function isInside(outer, inner) {
  const rel = path16.relative(outer, inner);
  return rel === "" || !rel.startsWith("..") && !path16.isAbsolute(rel);
}
function resolveScope(cfg, cwd = process.cwd(), all = false) {
  if (cfg.allowedCorpora) return { corpora: cfg.corpora, reason: "all" };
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
function openLibrary(cfg = loadConfig(), env = process.env, lo = {}) {
  const store = storeRoot(cfg, env);
  const pick = (opts = {}) => opts.corpus ? cfg.corpora.filter((c) => c.id === opts.corpus) : resolveScope(cfg, opts.cwd ?? process.cwd(), opts.all === true).corpora;
  const metaFor = (c, filter) => {
    const rm = resolveMetadata(cfg, c);
    if (!rm) return filter ? "left-out" : void 0;
    return { docs: metaView(store, c.id)?.docs ?? /* @__PURE__ */ new Map(), ...filter ? { test: compileMetaFilter(filter, rm) } : {} };
  };
  const handOn = (c, k, take) => {
    const f = poolSettings(c).fusedDepth;
    return f === void 0 ? take : Math.max(k, f);
  };
  const search2 = (query, opts = {}) => {
    const k = Math.max(1, Math.min(opts.k ?? 6, 20));
    const merged = [];
    const take = Math.max(opts.perFile ? k * 4 : k, opts.pool ? Math.min(Math.floor(opts.pool), 60) : 0);
    for (const c of pick(opts)) {
      const mo = metaFor(c, opts.meta);
      if (mo === "left-out") continue;
      const p = withPool(cfg, c);
      merged.push(...search(opts.lexical ? { ...p, semantic: false } : p, query, handOn(p, k, take), store, env, mo));
    }
    const ranked = merged.sort((a, b) => b.score - a.score);
    const sorted = opts.refine ? opts.refine(ranked) : ranked;
    const kept = opts.perFile ? sorted.filter((h, i) => sorted.slice(0, i).filter((x) => x.file === h.file).length < opts.perFile) : sorted;
    return kept.slice(0, k).map((h, i) => ({ ...h, n: i + 1 }));
  };
  const searchAsync2 = async (query, opts = {}) => {
    const k = Math.max(1, Math.min(opts.k ?? 6, 20));
    const merged = [];
    const extras = [];
    const notes = [];
    const ctx = { queries: /* @__PURE__ */ new Map(), ...lo.local ? { local: lo.local } : {} };
    const picked = pick(opts);
    const rr = cfg.rerank ? resolveRerank(cfg, picked, env) : { kind: "none" };
    const take = Math.max(opts.perFile ? k * 4 : k, opts.pool ? Math.min(Math.floor(opts.pool), 60) : 0, rr.kind === "on" && !opts.lexical ? rr.s.topN : 0);
    const none = [];
    const unread = [];
    for (const c of picked) {
      const mo = metaFor(c, opts.meta);
      if (mo === "left-out") {
        none.push(c.id);
        continue;
      }
      if (opts.meta && mo && mo.docs.size === 0) unread.push(c.id);
      const p = withPool(cfg, c);
      const r = await searchAsync(opts.lexical ? { ...p, semantic: false } : p, cfg, query, handOn(p, k, take), store, env, ctx, mo);
      merged.push(...r.hits);
      if (r.extra) extras.push(...r.extra);
      if (r.note) notes.push(r.note);
    }
    if (none.length) notes.push(`Not searched because the metadata filter cannot apply (no metadata block): ${none.join(", ")}.`);
    if (unread.length) notes.push(`No document of ${unread.join(", ")} has its metadata read yet, so the metadata filter matched nothing there: run nexus-librarian index.`);
    const ranked = merged.sort((a, b) => b.score - a.score);
    const sorted = opts.refine ? opts.refine(ranked) : ranked;
    const perFileCut = (list) => opts.perFile ? list.filter((h, i) => list.slice(0, i).filter((x) => x.file === h.file).length < opts.perFile) : list;
    const kept = perFileCut(sorted);
    if (rr.kind === "none") return { hits: kept.slice(0, k).map((h, i) => ({ ...h, n: i + 1 })), ...notes.length ? { note: notes.join(" ") } : {} };
    const rk = await rerankHits(rr, query, kept, k, { env, ...opts.refine ? { perDocument: { candidates: perFileCut(ranked), reduce: opts.refine } } : {}, ...opts.lexical ? { lexical: true } : {}, ...extras.length ? { extra: extras.sort((a, b) => b.score - a.score) } : {}, ...lo.rerankFetch ? { fetchFn: lo.rerankFetch } : {}, ...lo.local ? { local: lo.local } : {} });
    if (rk.note) notes.push(rk.note);
    return { hits: rk.hits, ...notes.length ? { note: notes.join(" ") } : {}, rerank: rk.info };
  };
  return {
    cfg,
    list: (o = {}) => {
      const anyRoot = cfg.corpora.some((c) => c.root);
      const scoped = anyRoot ? new Set(resolveScope(cfg, o.cwd ?? process.cwd()).corpora.map((c) => c.id)) : null;
      return cfg.corpora.map((c) => ({ id: c.id, title: (c.title ?? c.id) + (c.builtin ? " (built-in)" : ""), paths: c.paths, ...c.builtin ? { builtin: true } : {}, ...scoped ? { ...c.root ? { root: c.root } : {}, inScope: scoped.has(c.id), everywhere: c.everywhere === true } : {} }));
    },
    search: search2,
    searchAsync: searchAsync2,
    graph: (hits, plan) => graphForHits(cfg, store, env, hits, plan.searched.map((e) => e.id)),
    entity: (ref, only) => entityOf(cfg, store, env, ref, only),
    related: (target, only) => relatedOf(cfg, store, env, target, only),
    plan: (opts = {}) => planSearch(cfg, opts),
    better: (query, hits, plan) => betterElsewhere(cfg, store, env, query, hits, plan),
    pending: (plan) => plan.searched.flatMap((p) => {
      const c = cfg.corpora.find((x) => x.id === p.id);
      if (!c) return [];
      const idx = buildIndex(c, store);
      return idx.pending > 0 ? [{ corpus: c.id, pending: idx.pending, total: idx.extractTotal }] : [];
    }),
    // (0.13.0) a caller that names no `k` gets `answer.passages` passages; without that setting nothing changes
    ask: async (query, o) => {
      const reads = answerReads(cfg.answer);
      const opts = o?.k === void 0 && reads.passagesSet ? { ...o, k: reads.passages } : o;
      const found = await searchAsync2(query, opts);
      const hits = found.hits;
      const plan = planSearch(cfg, opts ?? {});
      const better = betterElsewhere(cfg, store, env, query, hits, plan);
      const sens = plan.searched.some((p) => cfg.corpora.find((c) => c.id === p.id)?.sensitive === true);
      const blocked = sens && cfg.answer?.provider === "openai-compatible" && !isPrivateEndpoint(cfg.answer.baseUrl);
      const answer2 = await answer(query, hits, blocked ? { ...cfg.answer, provider: "extractive" } : cfg.answer, env, fetch, plan.searched.map((c) => c.id));
      return { hits, plan, better, ...found.note ? { note: found.note } : {}, ...found.rerank ? { rerank: found.rerank } : {}, answer: blocked ? { ...answer2, note: "a library searched here is marked sensitive and the answer model is not on this machine or a private network, so no passage was sent to it; showing the extracted passages" } : answer2 };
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

// src/perDocument.ts
import path17 from "node:path";
var docStem = (rel) => {
  const x = path17.extname(rel);
  return x ? rel.slice(0, -x.length) : rel;
};
var stemOf = docStem;
function refineBy(mode, perDocument) {
  if (mode === "none" && perDocument === void 0) return void 0;
  const n3 = Math.max(1, Math.floor(perDocument ?? 1));
  const byStem = mode === "stem";
  return (hits) => {
    const primary = /* @__PURE__ */ new Map();
    const taken = /* @__PURE__ */ new Map();
    const siblings = /* @__PURE__ */ new Map();
    const kept = [];
    for (const h of hits) {
      const key = `${h.corpus}\0${byStem ? stemOf(h.rel) : h.rel}`;
      const first = primary.get(key) ?? (primary.set(key, h.rel), h.rel);
      if (h.rel !== first) {
        const l = siblings.get(key) ?? [];
        if (!l.includes(h.rel)) l.push(h.rel);
        siblings.set(key, l);
        continue;
      }
      const c = taken.get(key) ?? 0;
      if (c >= n3) continue;
      taken.set(key, c + 1);
      kept.push({ h, key });
    }
    return kept.map(({ h, key }) => {
      const also = siblings.get(key);
      return also?.length ? { ...h, alsoIn: [...also] } : h;
    });
  };
}
var poolFor = (k, perDocument) => Math.min(Math.max(k, 1) * 3 * Math.max(1, perDocument ?? 1), 60);

// src/graphBuild.ts
import crypto5 from "node:crypto";
import path18 from "node:path";
var TOPIC_KIND = "topic";
var DOC_KIND = "document";
var TERM_KIND = "term";
var IDENT_KINDS = /* @__PURE__ */ new Set(["standard", "document", "part"]);
var COMENTION_PER_PASSAGE = 12;
var DICT_GROUP = 300;
var PLURAL = "(?:es|s)?";
var ABBR_NAME = /^[A-Z][A-Z0-9/.&-]{1,11}$/;
var sha1 = (...parts) => {
  const h = crypto5.createHash("sha1");
  for (const p of parts) h.update(p).update("\0");
  return h.digest("hex");
};
var escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var Tally = class {
  m = /* @__PURE__ */ new Map();
  add(group, copy) {
    let a = this.m.get(group);
    if (!a) {
      a = [];
      this.m.set(group, a);
    }
    a[copy] = (a[copy] ?? 0) + 1;
  }
  /** how many documents (groups of copies) have at least one thing counted */
  documents() {
    return this.m.size;
  }
  total() {
    let t = 0;
    for (const a of this.m.values()) {
      let mx = 0;
      for (const v of a) if (v !== void 0 && v > mx) mx = v;
      t += mx;
    }
    return t;
  }
};
var REPEATED_HEADING = 4;
var standardBase = (name2) => name2.replace(/:\d{4}$/, "");
var copyRank = (ext) => ext === "pdf" ? 1 : 0;
function mergeGraph(corpus, docs, textOf2, s, meta) {
  const idOf = (kind, name2) => {
    const base = slug(IDENT_KINDS.has(kind) ? identKey(name2) : termKey(name2));
    const k = kind.replace(/[^a-z0-9_-]/g, "");
    return `${corpus}:${k}:${base || "u-" + sha1(name2).slice(0, 10)}`;
  };
  const ents = /* @__PURE__ */ new Map();
  const rels = /* @__PURE__ */ new Map();
  const getEnt = (kind, name2, id = idOf(kind, name2)) => {
    let e = ents.get(id);
    if (!e) {
      e = { id, kind, name: name2, aliases: /* @__PURE__ */ new Set(), keys: /* @__PURE__ */ new Set(), t: new Tally(), n: 0 };
      ents.set(id, e);
    }
    return e;
  };
  const alias = (e, a) => {
    const t = cleanName(a);
    if (t && t.toLowerCase() !== e.name.toLowerCase() && e.aliases.size < 8) e.aliases.add(t);
  };
  const addRel = (kind, src, dst, chunkKey2, evidence, gi, ci) => {
    if (src === dst) return;
    const [a, b] = kind === "related_to" && src > dst ? [dst, src] : [src, dst];
    const id = "r_" + sha1(kind, a, b).slice(0, 12);
    let r = rels.get(id);
    if (!r) {
      r = { id, kind, src: a, dst: b, weight: 1, t: new Tally(), evidence, chunkKey: chunkKey2 };
      rels.set(id, r);
    }
    if (kind !== "part_of") r.t.add(gi, ci);
  };
  const ev = (key, pos) => {
    const t = textOf2(key);
    if (!t) return "";
    const a = t.lastIndexOf("\n", pos - 1) + 1;
    const b = t.indexOf("\n", pos);
    return oneLine(t.slice(a, b < 0 ? t.length : b), 140);
  };
  const mentionOf = (e, key, gi, ci) => {
    if (!e.keys.has(key)) {
      e.keys.add(key);
      e.t.add(gi, ci);
    }
  };
  const byKey = /* @__PURE__ */ new Map();
  docs.forEach((d, i) => {
    const k = s.mergeCopies ? docStem(d.rel) : d.rel;
    const l = byKey.get(k);
    if (l) l.push(i);
    else byKey.set(k, [i]);
  });
  const groups = [...byKey.values()].map((m) => m.sort((a, b) => copyRank(docs[a].ext) - copyRank(docs[b].ext) || (docs[a].rel < docs[b].rel ? -1 : 1))).sort((a, b) => docs[a[0]].rel < docs[b[0]].rel ? -1 : 1);
  const stemOf2 = (rel) => rel.split("/").pop().replace(/\.[^.]+$/, "");
  const known = /* @__PURE__ */ new Set();
  for (const d of docs) {
    for (const n3 of d.numbers) known.add(n3);
    for (const c of d.chunks) for (const f of c.f) if (f.kind === DOC_KIND && !f.w) known.add(identKey(f.name));
  }
  const numsOf = docs.map((d) => d.numbers.length ? d.numbers : (d.weak ?? []).filter((n3) => known.has(n3)));
  const groupNums = groups.map((m) => [...new Set(m.flatMap((i) => numsOf[i]))]);
  const stemCount = /* @__PURE__ */ new Map();
  for (const m of groups) {
    const k = stemOf2(docs[m[0]].rel).toLowerCase();
    stemCount.set(k, (stemCount.get(k) ?? 0) + 1);
  }
  const docName = groups.map((m, g) => groupNums[g][0] ?? ((stemCount.get(stemOf2(docs[m[0]].rel).toLowerCase()) ?? 1) > 1 ? docs[m[0]].rel.replace(/\.[^.]+$/, "") : stemOf2(docs[m[0]].rel)));
  const docEntId = groups.map((_, g) => idOf(DOC_KIND, docName[g]));
  const numberIndex = /* @__PURE__ */ new Map();
  groups.forEach((_, g) => {
    for (const n3 of groupNums[g]) if (!numberIndex.has(n3)) numberIndex.set(n3, g);
  });
  const relIndex = /* @__PURE__ */ new Map();
  groups.forEach((m, g) => {
    for (const i of m) {
      const lc = docs[i].rel.toLowerCase();
      relIndex.set(lc, g);
      const noExt = lc.replace(/\.[^./]+$/, "");
      if (!relIndex.has(noExt)) relIndex.set(noExt, g);
    }
  });
  const docEnt = (g) => {
    const e = getEnt(DOC_KIND, docName[g], docEntId[g]);
    e.doc = g;
    const st = stemOf2(docs[groups[g][0]].rel);
    if (st.toLowerCase() !== docName[g].toLowerCase()) alias(e, st);
    return e;
  };
  const resolveLink = (target, fromRel) => {
    let t = target.split("#")[0].split("?")[0];
    if (!t) return void 0;
    try {
      t = decodeURIComponent(t);
    } catch {
    }
    const joined = t.startsWith("/") ? t.slice(1) : path18.posix.join(path18.posix.dirname(fromRel), t);
    const norm = path18.posix.normalize(joined);
    if (norm.startsWith("../") || norm === ".." || path18.posix.isAbsolute(norm)) return void 0;
    const lc = norm.toLowerCase();
    return relIndex.get(lc) ?? relIndex.get(lc.replace(/\.[^./]+$/, "")) ?? relIndex.get(lc + ".md");
  };
  const stdForms = /* @__PURE__ */ new Map();
  for (const d of docs) for (const c of d.chunks) for (const f of c.f) if (f.kind === "standard") {
    const k = identKey(standardBase(f.name));
    const l = stdForms.get(k) ?? /* @__PURE__ */ new Set();
    l.add(f.name);
    stdForms.set(k, l);
  }
  const stdEnt = (name2) => {
    const base = standardBase(name2);
    const forms = [...stdForms.get(identKey(base)) ?? /* @__PURE__ */ new Set([name2])].sort();
    const bare = forms.find((f) => f === standardBase(f));
    const display = bare ?? (forms.length === 1 ? forms[0] : standardBase(forms[0]));
    const e = getEnt("standard", display, idOf("standard", base));
    for (const f of forms) alias(e, f);
    return e;
  };
  const terms = /* @__PURE__ */ new Map();
  const abbrOf = /* @__PURE__ */ new Map();
  const defsOf = (f) => f.filter((x) => x.def && x.kind === TERM_KIND);
  for (const d of docs) for (const c of d.chunks) for (const f of defsOf(c.f)) for (const a of f.aliases ?? []) {
    if (!abbrOf.has(a)) abbrOf.set(a, termKey(f.name));
  }
  for (const d of docs) for (const c of d.chunks) for (const f of defsOf(c.f)) {
    let key = termKey(f.name);
    const redirect = ABBR_NAME.test(f.name) ? abbrOf.get(f.name) : void 0;
    if (redirect && redirect !== key) key = redirect;
    const t = terms.get(key) ?? { name: redirect ? terms.get(redirect)?.name ?? f.name : f.name, aliases: /* @__PURE__ */ new Set() };
    terms.set(key, t);
    if (f.name !== t.name) t.aliases.add(f.name);
    for (const a of f.aliases ?? []) t.aliases.add(a);
  }
  const dictNames = [];
  const dictAbbr = /* @__PURE__ */ new Map();
  const formKey = /* @__PURE__ */ new Map();
  const addForm = (key, form) => {
    if (ABBR_NAME.test(form)) {
      if (!dictAbbr.has(form)) dictAbbr.set(form, key);
    } else if (form.length >= 3 && !/^\d+$/.test(form)) {
      dictNames.push({ key, form });
      if (!formKey.has(termKey(form))) formKey.set(termKey(form), key);
    }
  };
  for (const [key, t] of terms) {
    addForm(key, t.name);
    for (const a of t.aliases) addForm(key, a);
  }
  const nameRx = [];
  dictNames.sort((a, b) => b.form.length - a.form.length || (a.form < b.form ? -1 : 1));
  for (let i = 0; i < dictNames.length; i += DICT_GROUP) nameRx.push(new RegExp(`(?<![\\p{L}\\p{N}])(?:${dictNames.slice(i, i + DICT_GROUP).map((x) => escapeRx(x.form).replace(/\s+/g, "\\s+")).join("|")})${PLURAL}(?![\\p{L}\\p{N}])`, "giu"));
  const abbrKeys = [...dictAbbr.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  const abbrRx = [];
  for (let i = 0; i < abbrKeys.length; i += DICT_GROUP) abbrRx.push(new RegExp(`(?<![\\p{L}\\p{N}])(?:${abbrKeys.slice(i, i + DICT_GROUP).map(escapeRx).join("|")})(?![\\p{L}\\p{N}])`, "gu"));
  const termEnt = (key) => {
    const t = terms.get(key);
    const e = getEnt(TERM_KIND, t.name, idOf(TERM_KIND, t.name));
    for (const a of t.aliases) alias(e, a);
    return e;
  };
  const dictionaryHits = (text2) => {
    const out = [];
    for (const rx of nameRx) for (const m of text2.matchAll(rx)) {
      const k2 = formKey.get(termKey(m[0].replace(/\s+/g, " ")));
      if (k2 && terms.has(k2)) out.push({ key: k2, pos: m.index ?? 0 });
    }
    for (const rx of abbrRx) for (const m of text2.matchAll(rx)) {
      const key = dictAbbr.get(m[0]);
      if (key) out.push({ key, pos: m.index ?? 0 });
    }
    return out;
  };
  const chunkInfo = /* @__PURE__ */ new Map();
  const mentionKeys = /* @__PURE__ */ new Set();
  groups.forEach((members, gi) => {
    const primary = docs[members[0]];
    const topicIdByPath = /* @__PURE__ */ new Map();
    const numbering = /* @__PURE__ */ new Map();
    const own = docEnt(gi).id;
    const wantsDocs = !s.kinds || s.kinds.includes(DOC_KIND);
    const numberOf = (n3, nh) => {
      const h = nh.get(n3);
      return h && wantsDocs && (!h.w || known.has(h.key)) ? h.key : void 0;
    };
    const topicFor = (path0, rep, nh) => {
      if (!s.topics) return void 0;
      const kept2 = [];
      for (const h of path0) {
        const n3 = cleanName(joinSpaced(h));
        if (n3 && !looksLikePerson(n3) && !isRunningLine(n3) && !rep.has(foldText(n3)) && numberOf(n3, nh) === void 0) kept2.push(n3);
      }
      if (!kept2.length) return void 0;
      const pkey = kept2.join("");
      const got = topicIdByPath.get(pkey);
      if (got) return got;
      const id = `${corpus}:${TOPIC_KIND}:${slug(primary.rel.replace(/\.[^.]+$/, "") + " " + kept2.join(" ")) || "u-" + sha1(primary.rel, pkey).slice(0, 10)}`;
      const e = getEnt(TOPIC_KIND, kept2[kept2.length - 1], id);
      topicIdByPath.set(pkey, e.id);
      const parent = kept2.length > 1 ? topicFor(kept2.slice(0, -1), rep, nh) : own;
      if (parent) addRel("part_of", e.id, parent, "", "", gi, 0);
      const num2 = /^(?:section\s+|clause\s+)?(\d{1,3}(?:\.\d{1,3}){0,4})[.)]?\s/i.exec(kept2[kept2.length - 1]);
      if (num2 && !numbering.has(num2[1])) numbering.set(num2[1], e.id);
      return e.id;
    };
    members.forEach((di, ci) => {
      const d = docs[di];
      const nh = /* @__PURE__ */ new Map();
      for (const c of d.chunks) for (const x of c.hn ?? []) if (!nh.has(x[0])) nh.set(x[0], { key: x[1], ...x[2] ? { w: true } : {} });
      const heads = /* @__PURE__ */ new Map();
      for (const c of d.chunks) if (c.hl) {
        const k = foldText(cleanName(joinSpaced(c.hl)));
        heads.set(k, (heads.get(k) ?? 0) + 1);
      }
      const rep = new Set([...heads].filter(([, c]) => c >= REPEATED_HEADING).map(([k]) => k));
      for (const c of d.chunks) topicFor(c.t, rep, nh);
      for (const c of d.chunks) {
        const here = /* @__PURE__ */ new Map();
        const note = (e, pos) => {
          mentionOf(e, c.k, gi, ci);
          if (!here.has(e.id) || here.get(e.id).pos > pos) here.set(e.id, { ent: e, pos });
        };
        const leaf = topicFor(c.t, rep, nh);
        if (leaf) mentionOf(ents.get(leaf), c.k, gi, ci);
        for (const h of c.t) {
          const key = numberOf(cleanName(joinSpaced(h)), nh);
          if (key !== void 0) {
            const g2 = numberIndex.get(key);
            mentionOf(g2 !== void 0 ? docEnt(g2) : getEnt(DOC_KIND, key), c.k, gi, ci);
          }
        }
        for (const f of c.f) {
          if (f.kind === TERM_KIND && f.def) {
            const key = termKey(f.name);
            const redirect = ABBR_NAME.test(f.name) ? abbrOf.get(f.name) : void 0;
            const k2 = terms.has(redirect ?? key) ? redirect ?? key : key;
            if (terms.has(k2)) note(termEnt(k2), f.pos);
            continue;
          }
          if (f.kind === DOC_KIND) {
            if (f.w && !known.has(identKey(f.name))) continue;
            const g2 = numberIndex.get(identKey(f.name));
            if (g2 !== void 0) {
              const t = docEnt(g2);
              note(t, f.pos);
              if (g2 !== gi) addRel("references", own, t.id, c.k, ev(c.k, f.pos), gi, ci);
            } else note(getEnt(DOC_KIND, identKey(f.name)), f.pos);
            continue;
          }
          if (f.kind === "standard") {
            note(stdEnt(f.name), f.pos);
            continue;
          }
          note(getEnt(f.kind, f.name), f.pos);
        }
        if (terms.size) {
          const tx = textOf2(c.k);
          if (tx) for (const h of dictionaryHits(tx)) note(termEnt(h.key), h.pos);
        }
        for (const r of c.r) {
          if (r.type === "link") {
            const t = resolveLink(r.target, d.rel);
            if (t !== void 0 && t !== gi) addRel("references", own, docEnt(t).id, c.k, ev(c.k, r.pos), gi, ci);
          } else {
            const target = numbering.get(r.number);
            if (target && target !== leaf) addRel("references", leaf ?? own, target, c.k, ev(c.k, r.pos), gi, ci);
          }
        }
        const named = [...here.values()].filter((x) => x.ent.kind !== TOPIC_KIND && x.ent.id !== own).sort((a, b) => a.pos - b.pos || (a.ent.id < b.ent.id ? -1 : 1)).slice(0, COMENTION_PER_PASSAGE);
        for (let i = 0; i < named.length; i++) for (let j = i + 1; j < named.length; j++) addRel("related_to", named[i].ent.id, named[j].ent.id, c.k, ev(c.k, named[i].pos), gi, ci);
        chunkInfo.set(c.k, [gi, c.s, c.e, c.t.join(" \u203A ")]);
      }
    });
  });
  for (const e of ents.values()) e.n = e.t.total();
  for (const r of rels.values()) r.weight = r.kind === "part_of" ? 1 : r.t.total();
  const dropped = {};
  let keepEnts = [...ents.values()];
  if (s.kinds) {
    const ok = new Set(s.kinds);
    keepEnts = keepEnts.filter((e) => ok.has(e.kind));
  }
  if (keepEnts.length > s.maxEntities) {
    const rank = (e) => e.kind === TOPIC_KIND ? 0 : e.kind === DOC_KIND && e.n === 0 ? 1 : 2;
    keepEnts = keepEnts.sort((a, b) => rank(b) - rank(a) || b.n - a.n || (a.id < b.id ? -1 : 1)).slice(0, s.maxEntities);
    dropped.entities = { kept: keepEnts.length, total: ents.size };
  }
  const kept = new Set(keepEnts.map((e) => e.id));
  keepEnts.sort((a, b) => a.id < b.id ? -1 : 1);
  let relList = [...rels.values()].filter((r) => kept.has(r.src) && kept.has(r.dst));
  if (relList.length > s.maxRelations) {
    const prio = (k) => k === "references" ? 2 : k === "part_of" ? 1 : 0;
    const total = relList.length;
    relList = relList.sort((a, b) => prio(b.kind) - prio(a.kind) || b.weight - a.weight || (a.id < b.id ? -1 : 1)).slice(0, s.maxRelations);
    dropped.relations = { kept: relList.length, total };
  }
  relList.sort((a, b) => a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : 1);
  const entities = {};
  const mentions = {};
  let cappedEntities = 0;
  let mentionTotal = 0;
  for (const e of keepEnts) {
    const keys = [...e.keys];
    const list = keys.length > s.maxMentions ? keys.slice(0, s.maxMentions) : keys;
    if (list.length < keys.length) cappedEntities++;
    entities[e.id] = { kind: e.kind, name: e.name, ...e.aliases.size ? { aliases: [...e.aliases].sort() } : {}, n: e.n, ...list.length < keys.length ? { nd: e.t.documents() } : {}, ...e.doc !== void 0 ? { doc: e.doc } : {} };
    if (list.length) {
      mentions[e.id] = list;
      mentionTotal += list.length;
      for (const k of list) mentionKeys.add(k);
    }
  }
  const chunks = {};
  for (const k of mentionKeys) {
    const i = chunkInfo.get(k);
    if (i) chunks[k] = i;
  }
  const truncated = Object.keys(dropped).length > 0;
  return {
    version: GRAPH_VERSION,
    corpus,
    builtAt: meta.builtAt,
    mode: "rules",
    rulesVersion: GRAPH_RULES_VERSION,
    inputKey: meta.inputKey,
    settingsKey: s.key,
    kinds: [...new Set(keepEnts.map((e) => e.kind))].sort(),
    counts: { entities: keepEnts.length, relations: relList.length, documents: groups.length, mentions: mentionTotal, citedNumbers: keepEnts.filter((e) => e.kind === DOC_KIND && e.doc === void 0).length },
    truncated,
    ...truncated ? { dropped } : {},
    ...cappedEntities ? { mentionsCut: { entities: cappedEntities, max: s.maxMentions } } : {},
    ...meta.problems.length ? { problems: meta.problems } : {},
    documents: groups.map((m) => {
      const p = docs[m[0]];
      return { rel: p.rel, title: p.title, ext: p.ext, ...m.length > 1 ? { copies: m.slice(1).map((i) => docs[i].rel) } : {} };
    }),
    entities,
    mentions,
    chunks,
    relations: relList.map((r) => ({ id: r.id, src: r.src, dst: r.dst, kind: r.kind, weight: r.weight, ...r.evidence ? { evidence: r.evidence } : {}, ...r.chunkKey ? { chunkKey: r.chunkKey } : {} }))
  };
}
function groupByDocument(c, store, chunks) {
  const keys = chunkKeys(c, store, chunks);
  const by = /* @__PURE__ */ new Map();
  chunks.forEach((chunk, i) => {
    const rel = relTo(c.paths, chunk.loc?.src ?? chunk.file);
    (by.get(rel) ?? by.set(rel, []).get(rel)).push({ chunk, key: keys[i] });
  });
  return [...by.entries()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map(([rel, list]) => ({ rel, chunks: list }));
}
function inputKeyOf(settingsKey, docs) {
  return sha1(String(GRAPH_VERSION), String(GRAPH_RULES_VERSION), settingsKey, ...docs.flatMap((d) => [d.rel, d.sig]));
}
var docSignature = (list) => sha1(...list.map((x) => x.key));
async function graphCorpus(c, cfg, store, env = process.env, o = {}) {
  try {
    return await graphStep(c, cfg, store, env, o);
  } catch (e) {
    return { state: "failed", reason: `could not be made (${String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 160)}); the index and the other steps are not affected`, entities: 0, relations: 0, documents: 0, mentions: 0, reextracted: 0, reused: 0, truncated: false, ms: 0 };
  }
}
async function graphStep(c, cfg, store, env, o) {
  const r = resolveGraph(cfg, c, env);
  if (r.kind === "none" || r.kind === "off") return null;
  const t0 = Date.now();
  const empty = { entities: 0, relations: 0, documents: 0, mentions: 0, reextracted: 0, reused: 0, truncated: false, ms: 0 };
  if (r.kind === "invalid") return { state: "invalid", reason: r.reason, ...empty };
  const s = r.s;
  const idx = buildIndex(c, store);
  const docsIn = groupByDocument(c, store, idx.chunks);
  const sigs = docsIn.map((d) => ({ rel: d.rel, sig: docSignature(d.chunks) }));
  const inputKey = inputKeyOf(s.key, sigs);
  const file = graphPath(store, c.id);
  const stored = readGraphFile(file);
  if (!o.force && stored && stored.inputKey === inputKey && stored.rulesVersion === GRAPH_RULES_VERSION) {
    return { state: "unchanged", entities: stored.counts.entities, relations: stored.counts.relations, documents: stored.counts.documents, citedNumbers: citedNumbersOf(stored), mentions: stored.counts.mentions, reextracted: 0, reused: stored.counts.documents, truncated: stored.truncated, ...stored.dropped ? { dropped: stored.dropped } : {}, ...stored.mentionsCut ? { mentionsCut: stored.mentionsCut } : {}, ...stored.problems ? { problems: stored.problems } : {}, ms: Date.now() - t0 };
  }
  const cache = o.force ? null : readDocsCache(graphDocsPath(store, c.id));
  const usable = cache && cache.settingsKey === s.key ? cache.docs : {};
  const matchers = makeMatchers(s);
  const timeouts = /* @__PURE__ */ new Set();
  const docs = [];
  let reextracted = 0;
  let reused = 0;
  let lap = Date.now();
  const texts = /* @__PURE__ */ new Map();
  for (let i = 0; i < docsIn.length; i++) {
    const d = docsIn[i];
    const sig = sigs[i].sig;
    for (const x of d.chunks) texts.set(x.key, x.chunk.text);
    const old = usable[d.rel];
    if (old && old.sig === sig) {
      docs.push(old);
      reused++;
      continue;
    }
    const exs = d.chunks.map((x) => {
      try {
        return extractChunk(x.chunk, x.key, matchers, timeouts);
      } catch {
        return { k: x.key, t: x.chunk.heading ? x.chunk.heading.split(" \u203A ").filter(Boolean) : [], s: x.chunk.start, e: x.chunk.end, f: [], r: [] };
      }
    });
    const head = d.chunks.slice(0, 2).map((x) => x.chunk.text).join("\n").slice(0, 1500);
    const firstHeading = exs.find((x) => x.t.length)?.t[0] ?? "";
    docs.push({ rel: d.rel, title: d.rel.split("/").pop().replace(/\.[^.]+$/, ""), ext: (d.rel.match(/\.([^./]+)$/)?.[1] ?? "").toLowerCase(), sig, numbers: ownNumbers(d.rel, firstHeading, head, matchers), weak: weakOwnNumbers(d.rel, firstHeading), chunks: exs });
    reextracted++;
    if (Date.now() - lap >= 25) {
      await new Promise((res) => setImmediate(res));
      lap = Date.now();
    }
  }
  const problems = [...s.problems];
  matchers.runners.forEach((m, i) => {
    if (!m.builtin && m.runner.strikes() > 0) problems.push(`pattern "${s.patterns[i].kind}" ran out of time on ${m.runner.strikes()} ${m.runner.strikes() === 1 ? "passage" : "passages"}${m.runner.off() ? " and was switched off for the rest of this run" : ""}: write it without nested repeats`);
  });
  const builtAt = Date.now();
  const graph = mergeGraph(c.id, docs, (k) => texts.get(k), s, { inputKey, builtAt, problems });
  const dc = { version: 1, rulesVersion: GRAPH_RULES_VERSION, settingsKey: s.key, docs: Object.fromEntries(docs.map((d) => [d.rel, d])) };
  writeJsonAtomic(graphDocsPath(store, c.id), dc);
  writeJsonAtomic(file, graph);
  forgetGraph(store, c.id);
  return { state: "built", entities: graph.counts.entities, relations: graph.counts.relations, documents: graph.counts.documents, citedNumbers: citedNumbersOf(graph), mentions: graph.counts.mentions, reextracted, reused, truncated: graph.truncated, ...graph.dropped ? { dropped: graph.dropped } : {}, ...graph.mentionsCut ? { mentionsCut: graph.mentionsCut } : {}, ...problems.length ? { problems } : {}, ms: Date.now() - t0 };
}
var n = (x) => x.toLocaleString("en-US");
var citedNumbersOf = (g) => g.counts.citedNumbers ?? Object.values(g.entities).filter((e) => e.kind === DOC_KIND && e.doc === void 0).length;
function formatDocumentCounts(documents, cited) {
  const files = `${n(documents)} ${documents === 1 ? "document" : "documents"} in the library`;
  return cited ? `${files}; ${n(cited)} other document ${cited === 1 ? "number is" : "numbers are"} cited but ${cited === 1 ? "is" : "are"} not ${cited === 1 ? "a file" : "files"} here` : files;
}
var formatMentionsCut = (c) => `${n(c.entities)} ${c.entities === 1 ? "entity lists" : "entities list"} only ${c.entities === 1 ? "its" : "their"} first ${n(c.max)} mentions; the true count is kept (maxMentions sets the length of the list)`;
function formatGraphSummary(id, g) {
  if (g.state === "invalid" || g.state === "failed") return `${id}: entity graph not made: ${g.reason}`;
  const cut2 = g.truncated ? `; TRUNCATED (${[g.dropped?.entities ? `entities ${n(g.dropped.entities.kept)} of ${n(g.dropped.entities.total)}` : "", g.dropped?.relations ? `relations ${n(g.dropped.relations.kept)} of ${n(g.dropped.relations.total)}` : ""].filter(Boolean).join(", ")}): raise maxEntities or maxRelations in the graph block` : "";
  const lines = [`${id}: entity graph ${g.state === "unchanged" ? "up to date" : "made"}: ${n(g.entities)} entities, ${n(g.relations)} relations; ${formatDocumentCounts(g.documents, g.citedNumbers)} (rules v${GRAPH_RULES_VERSION}; ${g.reextracted} read now, ${g.reused} unchanged)${cut2}`];
  if (g.mentionsCut) lines.push(`  ${formatMentionsCut(g.mentionsCut)}`);
  for (const p of g.problems ?? []) lines.push(`  graph: ${p}`);
  return lines.join("\n");
}

// src/graphReport.ts
import fs12 from "node:fs";
var n2 = (x) => x.toLocaleString("en-US");
function graphReport(cfg, c, store, env = process.env, chunks) {
  const r = resolveGraph(cfg, c, env);
  if (r.kind === "none") return void 0;
  if (r.kind === "off") return { state: "off", mode: "rules", reason: r.reason, patterns: 0 };
  if (r.kind === "invalid") return { state: "invalid", mode: "rules", reason: r.reason, patterns: 0 };
  const s = r.s;
  const g = loadGraphFile(store, c.id);
  const base = { mode: "rules", patterns: s.custom, ...s.problems.length ? { problems: s.problems } : {} };
  if (!g) return { state: "absent", ...base, reason: `no graph made yet: run nexus-librarian index ${c.id}` };
  const stale = g.rulesVersion !== GRAPH_RULES_VERSION || g.settingsKey !== s.key;
  const probs = [...base.problems ?? [], ...(g.problems ?? []).filter((p) => !(base.problems ?? []).includes(p))];
  let outOfDate;
  if (chunks && !stale) {
    try {
      const docs = groupByDocument(c, store, chunks).map((d) => ({ rel: d.rel, sig: docSignature(d.chunks) }));
      outOfDate = inputKeyOf(s.key, docs) !== g.inputKey;
    } catch {
    }
  }
  return {
    state: stale ? "stale" : "built",
    ...base,
    ...stale ? { reason: g.rulesVersion !== GRAPH_RULES_VERSION ? "made by other rules: run index to make it again" : "made with other settings: run index to make it again" } : {},
    entities: g.counts.entities,
    relations: g.counts.relations,
    documents: g.counts.documents,
    citedNumbers: citedNumbersOf(g),
    mentions: g.counts.mentions,
    builtAt: new Date(g.builtAt).toISOString(),
    rulesVersion: g.rulesVersion,
    truncated: g.truncated,
    ...g.dropped ? { dropped: g.dropped } : {},
    ...g.mentionsCut ? { mentionsCut: g.mentionsCut } : {},
    ...outOfDate !== void 0 ? { outOfDate } : {},
    ...probs.length ? { problems: probs } : {}
  };
}
function leftoverGraph(cfg, c, store, env = process.env) {
  if (resolveGraph(cfg, c, env).kind !== "none") return void 0;
  const file = graphPath(store, c.id);
  try {
    return fs12.statSync(file).isFile() ? file : void 0;
  } catch {
    return void 0;
  }
}
var formatLeftoverGraph = (file) => `a graph from an earlier configuration is on disk and is not used; delete ${file} or configure a graph block`;
function formatGraphReport(id, g, indent = "") {
  const head = `${indent}entity graph (rules)`;
  if (g.state === "off") return [`${head} off: ${g.reason ?? "not used"}`];
  if (g.state === "invalid") return [`${head} invalid: ${g.reason ?? "the block cannot be used"}. No graph is made or shown until it is fixed.`];
  const lines = [];
  if (g.state === "absent") lines.push(`${head} absent: ${g.reason ?? `run nexus-librarian index ${id}`}`);
  else {
    const cut2 = g.truncated ? `; TRUNCATED${g.dropped?.entities ? ` (entities ${n2(g.dropped.entities.kept)} of ${n2(g.dropped.entities.total)})` : ""}${g.dropped?.relations ? ` (relations ${n2(g.dropped.relations.kept)} of ${n2(g.dropped.relations.total)})` : ""}` : "; not truncated";
    lines.push(`${head} ${g.state}: ${n2(g.entities ?? 0)} entities, ${n2(g.relations ?? 0)} relations; ${formatDocumentCounts(g.documents ?? 0, g.citedNumbers)} (rules v${g.rulesVersion}, made ${g.builtAt}${cut2})${g.state === "stale" ? `; ${g.reason}` : ""}${g.outOfDate ? `; the passages changed since: run nexus-librarian index ${id}` : ""}`);
  }
  if (g.mentionsCut) lines.push(`${indent}  ${formatMentionsCut(g.mentionsCut)}`);
  for (const p of g.problems ?? []) lines.push(`${indent}  graph pattern: ${p}`);
  return lines;
}
function formatGraphView(v, indent = "") {
  const hit = v.graph.nodes.filter((x) => x.hit && x.kind !== "topic").slice(0, 10);
  const lines = [`${indent}Entities in these passages: ${hit.length ? hit.map((x) => `${oneLine(x.kind, 30)} ${oneLine(x.name, 60)}`).join("; ") : "(none)"}.`];
  if (v.related.length) lines.push(`${indent}Related documents: ${v.related.map((d) => `${oneLine(d.drivePath ?? d.title, 80)}${d.shared ? ` (${d.shared} in common)` : ""}`).join("; ")}.`);
  if (v.note) lines.push(`${indent}${oneLine(v.note, 300)}`);
  return lines;
}
function neighbours(self, edges) {
  const by = /* @__PURE__ */ new Map();
  for (const x of edges) {
    const id = x.src === self ? x.dst : x.src;
    const b = by.get(id) ?? { id, kinds: [], total: 0 };
    by.set(id, b);
    if (!b.kinds.includes(x.kind)) b.kinds.push(x.kind);
    b.total += x.weight && x.weight > 0 ? x.weight : 1;
  }
  return [...by.values()];
}
var docLabel = (d, max = 100) => `${oneLine(d.drivePath ?? d.title, max)}${d.copies?.length ? ` (also ${d.copies.slice(0, 3).map((c) => oneLine(c, 60)).join(", ")})` : ""}`;
function formatEntityResult(ref, r) {
  const q = oneLine(ref, 100);
  if (r.matches?.length) return [`Several things match "${q}": give the id of one.`, ...r.matches.map((m) => `  ${oneLine(m.kind, 30)}  ${oneLine(m.name, 100)}  (${oneLine(m.id, 200)})`), ...r.note ? [oneLine(r.note, 300)] : []].join("\n");
  const e = r.entity;
  if (!e) return [`No entity "${q}" in the libraries searched.`, ...r.note ? [oneLine(r.note, 300)] : []].join("\n");
  const nameOf = new Map(r.nodes.map((x) => [x.id, `${oneLine(x.kind, 30)} ${oneLine(x.name, 80)}`]));
  const lines = [`${oneLine(e.kind, 30)}  ${oneLine(e.name, 100)}  (${oneLine(e.id, 200)})`];
  if (e.aliases?.length) lines.push(`  also written: ${e.aliases.map((a) => oneLine(a, 80)).join(", ")}`);
  const total = e.documentCount ?? r.documents.length;
  lines.push(`  named in ${e.mentions ?? 0} ${e.mentions === 1 ? "passage" : "passages"}${total ? ` of ${n2(total)} ${total === 1 ? "document" : "documents"}` : ""}`);
  if (r.edges.length) lines.push(`  connected to: ${neighbours(e.id, r.edges).slice(0, 12).map((x) => `${nameOf.get(x.id) ?? "?"} (${x.kinds.length === 1 ? `${oneLine(x.kinds[0], 30)}${x.total > 1 ? `, ${x.total}` : ""}` : `${x.kinds.map((k) => oneLine(k, 30)).join(", ")}; ${x.total} in all`})`).join("; ")}`);
  if (r.documents.length) {
    const shown2 = Math.min(10, r.documents.length);
    lines.push(`  documents${shown2 < total ? ` (first ${shown2} of ${n2(total)})` : ""}: ${r.documents.slice(0, shown2).map((d) => `${docLabel(d)}${d.shared ? ` (${d.shared})` : ""}`).join("; ")}`);
  }
  for (const p of (r.passages ?? []).slice(0, 8)) lines.push(`  passage: ${oneLine(p.documentId, 160)}${p.heading ? ` \u203A ${oneLine(p.heading, 100)}` : ""}  (lines ${oneLine(p.lines, 20)})`);
  if (r.note) lines.push(oneLine(r.note, 300));
  return lines.join("\n");
}
function formatRelatedResult(ref, r) {
  const q = oneLine(ref, 100);
  if (r.matches?.length) return [`Several documents match "${q}": give the path of one.`, ...r.matches.map((m) => `  ${oneLine(m.id, 200)}`), ...r.note ? [oneLine(r.note, 300)] : []].join("\n");
  if (!r.found) return [`No document or passage "${q}" in a graph of the libraries searched.`, ...r.note ? [oneLine(r.note, 300)] : []].join("\n");
  const t = r.target;
  const lines = [`Related to ${oneLine(t.documentId, 200)}${t.passage ? `, lines ${oneLine(t.passage, 20)}` : ""}`];
  lines.push(...formatGraphView({ graph: r.graph, related: r.related, ...r.note ? { note: r.note } : {} }, "  "));
  return lines.join("\n");
}

export {
  LibrarianError,
  normalizeAllowList,
  restrictConfig,
  unknownCorpusError,
  PDF_COPY_WORD_EXTENSIONS,
  PDF_COPY_DEFAULT_TIMEOUT_SEC,
  PDF_COPY_FORMAT_VERSION,
  PDF_COPY_MAP_VERSION,
  cleanPdfCopyBlock,
  mergePdfCopyBlocks,
  resolvePdfCopy,
  MAX_PATTERN_CHARS,
  PATTERN_BUDGET_MS,
  staticProblem,
  GRAPH_VERSION,
  GRAPH_RULES_VERSION,
  GRAPH_FILE,
  GRAPH_DOCS_FILE,
  DEFAULT_MAX_ENTITIES,
  DEFAULT_MAX_MENTIONS,
  DEFAULT_MAX_RELATIONS,
  DEFAULT_PATTERNS,
  cleanGraphBlock,
  mergeGraphBlocks,
  graphKilled,
  graphBlockOf,
  hasGraphBlock,
  resolveGraph,
  VISION_DEFAULTS,
  PAGE_READ_FORMAT_VERSION,
  DEFAULT_VISION_PROMPT,
  cleanVisionBlock,
  mergeVisionBlocks,
  isPrivateHost,
  resolveVision,
  pageKeyOf,
  configFiles,
  BUILTIN_CORPUS_ID,
  packageDir,
  builtinCorpusDir,
  builtinCorpus,
  sgrepHintOf,
  applySgrepPath,
  loadConfig,
  loadConfigFile,
  mergeConfigs,
  DEFAULT_WORD_DEPTH,
  withPool,
  poolSettings,
  storeRoot,
  chunkText,
  tokenize,
  Bm25,
  LOC_RULE_VERSION,
  formatSkippedLinks,
  listFiles,
  indexPath,
  pdfCopyDir,
  isUnderDir,
  forgetIndex,
  resetCaches,
  readIndexFile,
  writeIndexFile,
  buildIndex,
  buildIndexAsync,
  openAt,
  META_FILE_VERSION,
  metaPath,
  metaSrcPath,
  readMetaFile,
  readSrcFile,
  writePrivateJson,
  metaView,
  forgetMetaView,
  pdfCopyJsonPath,
  readPdfCopyFile,
  writePdfCopyFile,
  copyNameFor,
  pdfCopyPathFor,
  writePrivateBytes,
  removeCopyFile,
  sweepCopies,
  pdfCopyView,
  forgetPdfCopyView,
  isPrivateEndpoint,
  isHeaderBlock,
  extractiveAnswer,
  answerReads,
  answerSettings,
  settingsLabel,
  answer,
  COLD_QUERY_WAIT_MS,
  LOAD_WAIT_ENV,
  DEFAULT_LOAD_TIMEOUT_MS,
  CLOSE_WAIT_MS,
  coldWaitFromEnv,
  coldWaitOf,
  defaultEmbedWorkerFile,
  LocalEmbedder,
  getLocalEmbedder,
  releaseLocalEmbedders,
  closeLocalEmbedders,
  LocalReranker,
  getLocalReranker,
  peekLocalReranker,
  DEFAULT_QUERY_TIMEOUT_MS,
  DEFAULT_INDEX_TIMEOUT_MS,
  DEFAULT_BATCH,
  DEFAULT_SEMANTIC_MIN,
  DEFAULT_NEURAL_DEPTH,
  DEFAULT_WORDS_FLOOR,
  DEFAULT_LOCAL_THREADS,
  DEFAULT_LOCAL_BATCH,
  DEFAULT_LOCAL_MAX_TOKENS,
  GEMINI_BASE_URL,
  DEFAULT_RATE_LIMIT_WAIT_MS,
  LOCAL_HOST,
  embeddingKilled,
  engineOf,
  resolveEmbedding,
  EmbedError,
  embedTexts,
  toEmbedError,
  embedQuery,
  localFacts,
  embedderIdentityOf,
  sgrepResolve,
  sgrepBinary,
  formatSgrep,
  semanticHealth,
  resetSemanticHealth,
  DEFAULT_SGREP_TIMEOUT_MS,
  sgrepTimeoutMs,
  sgrepSearch,
  VECTORS_BIN,
  VECTORS_META,
  chunkKey,
  chunkKeys,
  embedInput,
  readVectors,
  quantizeInt8,
  encodeRow,
  writeVectors,
  rewriteMeta,
  vectorCompat,
  neuralHealth,
  resetNeuralHealth,
  neuralNote,
  fallbackLabel,
  neuralReport,
  probeNeural,
  rateLimitLine,
  embedIndex,
  search,
  relTo,
  searchAsync,
  localRerankFacts,
  DEFAULT_RERANK_TOP_N,
  DEFAULT_RERANK_BLEND,
  DEFAULT_RERANK_MAX_CHARS,
  DEFAULT_RERANK_TIMEOUT_MS,
  DEFAULT_RERANK_DOCUMENT_SLOTS,
  DEFAULT_LOCAL_RERANK_MODEL_FILE,
  DEFAULT_LOCAL_RERANK_THREADS,
  DEFAULT_LOCAL_RERANK_MAX_TOKENS,
  DEFAULT_LOCAL_RERANK_TOP_N,
  DEFAULT_LOCAL_RERANK_TIMEOUT_MS,
  RERANK_FUSED_KEEP,
  RERANK_MAX_ADMITTED,
  RERANK_MIN_LISTED_TO_ADMIT,
  rerankKilled,
  resolveRerank,
  RerankError,
  parseScores,
  rerankScores,
  blendOrder,
  arrangeWindow,
  rerankHits,
  rerankReport,
  probeRerank,
  formatRerank,
  graphPath,
  graphDocsPath,
  readGraphFile,
  graphActive,
  graphForHits,
  entityOf,
  relatedOf,
  validateMetaFilter,
  compileMetaFilter,
  parseMetaFlags,
  isInside,
  resolveScope,
  planSearch,
  describePlan,
  planJson,
  openLibrary,
  formatAnswer,
  refineBy,
  poolFor,
  mergeGraph,
  graphCorpus,
  formatGraphSummary,
  graphReport,
  leftoverGraph,
  formatLeftoverGraph,
  formatGraphReport,
  formatGraphView,
  formatEntityResult,
  formatRelatedResult
};
//# sourceMappingURL=chunk-A42HJC2G.js.map
