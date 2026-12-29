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
  const list3 = normalizeAllowList(allowed);
  if (list3 === void 0) return cfg;
  const effective = cfg.allowedCorpora ? list3.filter((id) => cfg.allowedCorpora.includes(id)) : list3;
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
      const lower3 = l.map((x) => x.trim().toLowerCase().replace(/^(?=[^.])/, "."));
      const ok = [...new Set(lower3.filter((x) => PDF_COPY_WORD_EXTENSIONS.includes(x)))];
      for (const x of lower3) if (!ok.includes(x)) problems.push(`"extensions": ${x.slice(0, 20)} is not a Word file type (use ${PDF_COPY_WORD_EXTENSIONS.join(" ")})`);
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
  const key2 = crypto.createHash("sha1").update(JSON.stringify({ r: GRAPH_RULES_VERSION, p: patterns.map((x) => [x.kind, x.source, x.flags]), kinds: kinds ?? null, maxEntities, maxMentions, maxRelations, topics, mergeCopies })).digest("hex");
  return { kind: "on", s: { mode: "rules", patterns, ...kinds ? { kinds } : {}, maxEntities, maxMentions, maxRelations, topics, mergeCopies, defaults, custom: specs.length, problems, key: key2 } };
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
  let key2 = "";
  try {
    key2 = crypto2.createHash("sha256").update(fs.readFileSync(path2.join(dir, "MANIFEST.json"))).digest("hex");
  } catch {
  }
  return { id: BUILTIN_CORPUS_ID, title: "nexus-cortex documentation", paths: [dir], extensions: [".md"], builtin: true, ...key2 ? { indexKey: key2 } : {} };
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
    const path24 = explicit ?? ownHint?.path ?? top;
    if (!path24) return c;
    const from = explicit ? "option" : ownHint ? ownHint.from : topFrom;
    return { ...c, semantic: { ...own, sgrepPath: path24, sgrepFrom: from } };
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
      const prose3 = typeof corpus.root === "string" && corpus.root ? { ...corpus.stem === void 0 ? { stem: true } : {}, ...corpus.minMass === void 0 ? { minMass: 0.35 } : {} } : {};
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
      byId.set(corpus.id, { ...prose3, ...rest, ...sem !== corpus.semantic ? { semantic: sem } : {}, ...extract ? { extract } : {}, ...corpusEmbeddingAt !== void 0 ? { embedding: corpusEmbeddingAt } : {}, ...corpusMeta !== void 0 ? { metadata: corpusMeta } : {}, ...corpusPdf !== void 0 ? { pdfCopy: corpusPdf } : {}, ...corpusVision !== void 0 ? { vision: corpusVision } : {}, ...corpusGraph !== void 0 ? { graph: corpusGraph } : {}, ...corpus.sensitive === true ? { sensitive: true } : {}, paths: corpus.paths.map((p) => path2.resolve(path2.dirname(f), p)), ...typeof corpus.root === "string" && corpus.root ? { root: path2.resolve(path2.dirname(f), corpus.root) } : {} });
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
  let doc2;
  try {
    doc2 = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new LibrarianError("failed", `Cannot read the configuration file ${file} (${e.code === "ENOENT" ? "not found" : e instanceof SyntaxError ? "not valid JSON" : e.code ?? "unreadable"}).`);
  }
  if (!doc2 || typeof doc2 !== "object" || Array.isArray(doc2)) throw new LibrarianError("failed", `Cannot read the configuration file ${file} (not a JSON object).`);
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
  for (const key2 of ["wordDepth", "fusedDepth"]) {
    const v = c[key2];
    if (v === void 0) continue;
    if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_POOL_DEPTH) out[key2] = v;
    else out.problems.push(`"${key2}" must be a whole number from 1 to ${MAX_POOL_DEPTH}`);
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
    const key2 = KEY_LINE.exec(l);
    if (key2) {
      listMayFollow = OPENS_A_VALUE.test(l.slice(key2[0].length).trim());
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
      const line2 = text2.slice(pos, eol);
      const blank = line2.trim() === "";
      const indented = INDENTED.test(line2);
      inCode = !blank && indented && !inList && (previousBlank || inCode);
      previousBlank = blank;
      if (!blank && !indented) inList = LIST_ITEM.test(line2);
      const fence = inCode ? null : FENCE_OPEN.exec(line2);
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
      const run2 = new RegExp(`(?<!\`)\`{${n3}}(?!\`)`, "g");
      run2.lastIndex = pos;
      const c = run2.exec(text2.slice(0, end));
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
  for (const line2 of body) {
    const to = from + line2.length;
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
    if (!touched) out.push(line2);
    else {
      if (cursor < to) addPiece(pieces, text2.slice(cursor, to));
      const kept3 = pieces.join("");
      if (!kept3.trim()) out.push(null);
      else out.push((/^\s/.test(line2) ? kept3 : kept3.trimStart()).trimEnd());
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
    let run2 = [];
    const close = () => {
      if (!run2.length) return;
      let s;
      let e;
      for (const i of run2) if (sec[i].trim()) {
        if (s === void 0) s = base + i;
        e = base + i;
      }
      paras.push({ text: run2.map((i) => sec[i]).join("\n"), ...s !== void 0 ? { s, e } : {} });
      run2 = [];
    };
    sec.forEach((l, i) => {
      if (l === null) return;
      if (l === "") close();
      else run2.push(i);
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
  lines.forEach((line2, i) => {
    const m = line2 === null ? null : (ext === ".adoc" ? ADOC_HEADING : MD_HEADING).exec(line2);
    if (m) {
      flush(i);
      const depth = m[1].length;
      trail.length = depth - 1;
      trail[depth - 1] = m[2].trim();
      heading = trail.filter(Boolean).join(" \u203A ");
    }
    buf.push(line2);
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
  const walk2 = (p, base, ancestors) => {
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
      for (const n3 of names) walk2(path3.join(p, n3), base, [...ancestors, here]);
    } else if (st.isFile() && exts.has(path3.extname(p).toLowerCase()) && (isExtractExt(path3.extname(p)) ? st.size <= resolveExtractConfig(corpus).maxFileMB * 1024 * 1024 && !formatSwitchedOff(path3.extname(p), corpus) : st.size <= MAX_FILE_BYTES)) {
      const low = p.toLowerCase();
      if (!excl.some((e) => low.includes(path3.sep + e + path3.sep) || low.endsWith(path3.sep + e))) out.push(p);
    }
  };
  for (const root of corpus.paths) walk2(root, root, []);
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
    const j2 = JSON.parse(fs2.readFileSync(file, "utf8"));
    return j2 && j2.version === INDEX_VERSION && j2.files && typeof j2.files === "object" ? j2 : null;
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
  const key2 = file;
  const copies = pdfCopyDir(storeDir, corpus.id);
  const listed = listFilesDetailed(corpus);
  const list3 = listed.files.filter((f) => !isUnderDir(copies, f));
  const stats = /* @__PURE__ */ new Map();
  for (const f of list3) {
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
  const hit = memo.get(key2);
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
  memo.set(key2, { sig: sigBase + ixSig(), index });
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
  const j2 = readJson2(file);
  if (!isObj3(j2) || j2["version"] !== META_FILE_VERSION || j2["corpus"] !== corpusId || !isObj3(j2["docs"]) || typeof j2["cfg"] !== "string") return null;
  return j2;
}
function readSrcFile(file, corpusId) {
  const j2 = readJson2(file);
  if (!isObj3(j2) || j2["version"] !== META_FILE_VERSION || j2["corpus"] !== corpusId || j2["reader"] !== READER_VERSION || !isObj3(j2["docs"])) return null;
  return j2;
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
  let j2;
  try {
    j2 = JSON.parse(fs4.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!isObj4(j2) || j2["version"] !== PDF_COPY_FILE_VERSION || j2["corpus"] !== corpusId || !isObj4(j2["entries"])) return null;
  return j2;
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
  const walk2 = (d) => {
    let names;
    try {
      names = fs4.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of names) {
      const p = path5.join(d, e.name);
      if (e.isDirectory()) {
        walk2(p);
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
  walk2(dir);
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

// src/redaction.ts
import fs7 from "node:fs";
import os3 from "node:os";
import path9 from "node:path";

// src/redact/rules.ts
var RULES_VERSION = "nexus.redact.rules/1";
var lazy = (make) => {
  let v;
  return () => v ??= make();
};
var globals;
var each = (re, text2, fn) => {
  let r = (globals ??= /* @__PURE__ */ new WeakMap()).get(re);
  if (!r) {
    r = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    globals.set(re, r);
  }
  for (let at = 0; ; ) {
    r.lastIndex = at;
    const m = r.exec(text2);
    if (!m) return;
    at = r.lastIndex + (m[0].length === 0 ? 1 : 0);
    fn(m);
  }
};
var groupSpan = (m, group = 1, tail3 = 0) => {
  const v = m[group];
  const end = m.index + m[0].length - tail3;
  return [end - v.length, end];
};
var keyShapes = lazy(() => [
  ["api-key", /(?<![A-Za-z0-9_-])sk-(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}/],
  ["api-key", /(?<![A-Za-z0-9_])(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/],
  ["token", /(?<![A-Za-z0-9_])gh[pousr]_[A-Za-z0-9]{20,}/],
  ["token", /(?<![A-Za-z0-9_])github_pat_[A-Za-z0-9_]{20,}/],
  ["token", /(?<![A-Za-z0-9_])hf_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{20,}/],
  ["api-key", /(?<![A-Za-z0-9_])AIza[A-Za-z0-9_-]{30,}/],
  ["api-key", /(?<![A-Za-z0-9_])AQ\.[A-Za-z0-9_-]{30,}/],
  ["api-key", /(?<![A-Za-z0-9_-])xai-[A-Za-z0-9]{20,}/],
  ["api-key", /(?<![A-Za-z0-9_-])gsk_[A-Za-z0-9]{20,}/],
  ["token", /(?<![A-Za-z0-9_])narjob_[A-Fa-f0-9]{24,}/],
  ["token", /(?<![A-Za-z0-9_])(?:nar|ncx|ncsb|nrl|nb)_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{16,}/],
  ["token", /(?<![A-Za-z0-9_-])xox[abposr]-(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{10,}/],
  ["access-key", /(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])/],
  ["token", /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{10,}/],
  ["token", /(?<![A-Za-z0-9_])npm_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}/],
  ["webhook", /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]{6,40}\/[A-Za-z0-9]{6,40}\/[A-Za-z0-9]{16,}/],
  ["access-key", /(?<![A-Za-z0-9_])AccountKey=[A-Za-z0-9+/]{40,}={0,2}/],
  ["token", /(?<![A-Za-z0-9_])whsec_[A-Za-z0-9]{24,}/],
  ["api-key", /(?<![A-Za-z0-9_.-])SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{30,}/],
  ["token", /(?<![A-Za-z0-9_-])glpat-[A-Za-z0-9_-]{20,}/],
  ["token", /(?<![A-Za-z0-9_.-])ya29\.[A-Za-z0-9_-]{30,}/],
  ["token", /(?<![A-Za-z0-9_])shp(?:at|ss|ca|pa)_[A-Fa-f0-9]{32,}/],
  ["api-key", /(?<![A-Za-z0-9])SK[0-9a-f]{32}(?![A-Za-z0-9])/],
  ["token", /(?<![A-Za-z0-9_-])[MNO][A-Za-z0-9_-]{23,27}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,40}/],
  ["token", /(?<![A-Za-z0-9_])\d{8,10}:AA[A-Za-z0-9_-]{32,35}(?![A-Za-z0-9_-])/],
  ["token", /(?<![A-Za-z0-9_-])pypi-[A-Za-z0-9_-]{50,}/],
  ["token", /(?<![A-Za-z0-9_])dop_v1_[a-f0-9]{64}/],
  ["token", /(?<![A-Za-z0-9_])r8_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}/],
  ["api-key", /(?<![A-Za-z0-9_-])pplx-(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}/],
  ["private-key", /(?<![A-Za-z0-9_-])AGE-SECRET-KEY-1[A-Z0-9]{50,}/],
  ["api-key", /(?<![A-Za-z0-9_-])key-[a-f0-9]{32}(?![A-Za-z0-9])/],
  ["webhook", /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{6,25}\/[A-Za-z0-9_-]{30,}/],
  ["webhook", /https:\/\/[a-z0-9.-]{1,60}\.webhook\.office\.com\/webhookb2\/[A-Za-z0-9@/-]{30,}/]
]);
var SAS_SIG = /[?&](?:sv|se|sp|sr)=[^\s"'<>]{1,300}?&sig=([A-Za-z0-9%+/=]{30,200})/;
var PLACEHOLDER_KEY = /…|\.\.\.|<|«|xxxx|example/i;
var PLACEHOLDER_VALUE = /…|\.\.\.$|«|»|xxxx|^x{3,}$/i;
var VARIABLE_NAME = /^`?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+`?$/;
function shapedKeys(text2, out) {
  for (const [kind, re] of keyShapes()) each(re, text2, (m) => {
    const end = m.index + m[0].length;
    if (PLACEHOLDER_KEY.test(m[0]) || /^(?:…|\.\.\.|<|«)/.test(text2.slice(end, end + 3))) return;
    const lead = m[0].startsWith("AccountKey=") ? "AccountKey=".length : 0;
    out.push({ class: "secret", kind, rule: "secret.key-shape", start: m.index + lead, end });
  });
}
var KEY_MARK = /-----(BEGIN|END) [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;
var B64_TOKEN = /^[A-Za-z0-9+/]+={0,2}$/;
var PEM_HEADER = /^(?:Proc-Type|DEK-Info|Version|Comment|MessageID|Charset):/;
function keyBodyLine(line2) {
  const t = line2.trim();
  if (!t || PEM_HEADER.test(t)) return true;
  const tokens = t.split(/(?:[ \t]|\\[rn])+/).filter(Boolean);
  return tokens.every((x) => B64_TOKEN.test(x) && (tokens.length === 1 || x.length >= 16));
}
function bodyAfter(text2, from) {
  const same5 = /(?:\\[rn]|[A-Za-z0-9+/=]{16,}|[A-Za-z0-9+/=]+(?=\\[rn]|\r?\n|$)|[ \t\r])*/y;
  same5.lastIndex = from;
  same5.exec(text2);
  let end = same5.lastIndex;
  if (end < text2.length && text2[end] !== "\n") return end;
  for (let at = end + 1; at <= text2.length; ) {
    const nl = text2.indexOf("\n", at);
    const stop = nl < 0 ? text2.length : nl;
    const line2 = text2.slice(at, stop);
    if (!keyBodyLine(line2)) break;
    if (line2.trim()) end = stop;
    at = stop + 1;
  }
  return end;
}
function bodyBefore(text2, at, floor) {
  const seg = text2.slice(floor, at);
  let start = seg.length;
  let to = seg.length;
  let first = true;
  for (; ; ) {
    const nl = to > 0 ? seg.lastIndexOf("\n", to - 1) : -1;
    const line2 = seg.slice(nl + 1, to);
    if (keyBodyLine(line2)) {
      if (line2.trim() || first) start = nl + 1;
    } else {
      if (first) {
        let i = line2.length;
        while (i > 0 && /[A-Za-z0-9+/=\\]/.test(line2[i - 1])) i--;
        if (line2.length - i >= 16) start = nl + 1 + i;
      }
      break;
    }
    if (nl < 0) break;
    to = nl;
    first = false;
  }
  return floor + start;
}
function privateKeys(text2, out) {
  const marks = [];
  each(KEY_MARK, text2, (m) => marks.push({ begin: m[1] === "BEGIN", start: m.index, end: m.index + m[0].length }));
  const nextEnd = new Array(marks.length);
  for (let i = marks.length - 1, n3 = -1; i >= 0; i--) {
    if (!marks[i].begin) n3 = i;
    nextEnd[i] = n3;
  }
  let done = 0;
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m.start < done) continue;
    let start = m.start;
    let stop;
    if (m.begin) stop = nextEnd[i] >= 0 ? marks[nextEnd[i]].end : bodyAfter(text2, m.end);
    else {
      start = bodyBefore(text2, m.start, done);
      stop = m.end;
    }
    out.push({ class: "secret", kind: "private-key", rule: "secret.private-key", start, end: stop });
    done = stop;
  }
}
var MATERIAL = /^[A-Za-z0-9+/]{32,120}={0,2}$/;
var LONG_MATERIAL = /^[A-Za-z0-9+/]{200,}={0,2}$/;
var HEX_ONLY = /^(?:[0-9a-f]+|[0-9A-F]+)={0,2}$/;
var LINE_MARK = /^(?:(?:>|[-*+]|\d{1,4}[.):])[ \t]+|>)+/;
var QUOTED_PIECE = /^[^"'|]{0,40}["']([A-Za-z0-9+/]{16,}={0,2})(?:\\[rn])?["'][ \t]*[+.,;)\\]{0,4}$/;
var fragment = (t) => t.length >= 4 && t.length <= 120 && B64_TOKEN.test(t) && (/[0-9+/=]/.test(t) || /[a-z][A-Z]/.test(t));
function random64(t) {
  let lower3 = 0;
  let upper = 0;
  let digit = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c >= 97 && c <= 122) lower3++;
    else if (c >= 65 && c <= 90) upper++;
    else if (c >= 48 && c <= 57) digit++;
  }
  return lower3 >= t.length * 0.15 && upper >= t.length * 0.15 && digit >= t.length * 0.05;
}
function keyMaterial(text2, out) {
  if (text2.length < 96) return;
  const lines = [];
  for (let at = 0; at <= text2.length; ) {
    const nl = text2.indexOf("\n", at);
    const stop = nl < 0 ? text2.length : nl;
    const raw = text2.slice(at, stop);
    const trimmed = raw.trim();
    if (trimmed) {
      const first = at + (raw.length - raw.trimStart().length);
      let t = trimmed;
      let from = 0;
      let whole = true;
      if (t.startsWith("|")) {
        const cell = cellsOfLine(raw).find((c) => MATERIAL.test(c.text) && !HEX_ONLY.test(c.text));
        if (cell) {
          lines.push({ t: cell.text, start: at + cell.start, end: at + cell.end, whole: false });
          at = stop + 1;
          continue;
        }
      }
      const mark = LINE_MARK.exec(t);
      if (mark) {
        from = mark[0].length;
        t = t.slice(from);
        whole = false;
      }
      const q = t.length <= 400 ? QUOTED_PIECE.exec(t) : null;
      if (q) {
        from += t.indexOf(q[1]);
        t = q[1];
        whole = false;
      }
      lines.push({ t, start: first + from, end: first + from + t.length, whole });
    }
    at = stop + 1;
  }
  const is = (i) => MATERIAL.test(lines[i].t) && !HEX_ONLY.test(lines[i].t);
  const push = (start, end) => {
    out.push({ class: "secret", kind: "key-material", rule: "secret.key-material", start, end });
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.t.length >= 200 && LONG_MATERIAL.test(l.t) && !HEX_ONLY.test(l.t) && random64(l.t)) {
      push(l.start, l.end);
      continue;
    }
    if (!is(i)) continue;
    let j2 = i;
    while (j2 + 1 < lines.length && is(j2 + 1)) j2++;
    if (j2 - i >= 2 && random64(lines.slice(i, j2 + 1).map((x) => x.t).join(""))) {
      const a = i > 0 && fragment(lines[i - 1].t) ? i - 1 : i;
      const b = j2 + 1 < lines.length && fragment(lines[j2 + 1].t) ? j2 + 1 : j2;
      let whole = true;
      for (let k = a; k <= b; k++) whole &&= lines[k].whole;
      if (whole) push(lines[a].start, lines[b].end);
      else for (let k = a; k <= b; k++) push(lines[k].start, lines[k].end);
    }
    i = j2;
  }
}
var URL_PASSWORD = /\b[a-z][a-z0-9+.-]{1,30}:\/\/[^\s/:@'"<>]*:([^\s/@'"<>]{1,200})@/i;
var AUTH_HEADER = /\b(?:proxy-)?authorization["']?\s*[:=]\s*["']?(?:(?:bearer|basic|token|apikey)\s+)?((?=[A-Za-z0-9._~+/=-]*[0-9=+/])[A-Za-z0-9._~+/=-]{8,})/i;
var KEY_HEADER = /\bx-(?:api-key|goog-api-key|auth-token)["']?\s*[:=]\s*["']?((?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]{8,})/i;
var BASIC_HEADER = /\b(?:proxy-)?authorization["']?\s*[:=]\s*["']?basic[ \t]{1,4}([^\s"'<>…]{8,400})/i;
var BEARER = /\bbearer\s+((?=[A-Za-z0-9._~+/=-]*\d)(?=[A-Za-z0-9._~+/=-]*[A-Za-z])[A-Za-z0-9._~+/=-]{16,})/i;
var BARE_AFTER_WORD = /(?<![A-Za-z0-9])(token|bearer|secret|(?:api|access|secret|private|licen[cs]e)[ _-]?key)[ \t]{1,40}([A-Za-z0-9+/=_-]{32,})(?![A-Za-z0-9+/=_-])/i;
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function bareTokens(text2, out) {
  each(BARE_AFTER_WORD, text2, (m) => {
    const word2 = m[1].toLowerCase();
    const v = m[2];
    const end = m.index + m[0].length;
    const start = end - v.length;
    if (!/[A-Za-z]/.test(v) || !/\d/.test(v) || /^[/-]/.test(v) || PLACEHOLDER_KEY.test(v) || VARIABLE_NAME.test(v) || /^\.[a-z]{1,5}(?![A-Za-z0-9])/.test(text2.slice(end, end + 7))) return;
    if (!UUID.test(v) && !v.split(/[-_]/).some((piece) => piece.length >= 20)) return;
    out.push({ class: "secret", kind: /token|bearer/.test(word2) ? "token" : "api-key", rule: "secret.labelled", start, end });
  });
}
var prose = lazy(() => new Set("to the a an is are and or of for in on by at with from as if it this that your you be been being not no can will must may should has have had when which who see required needed protected protection used set changed entered requested correct incorrect wrong lost forgotten displayed shown enabled disabled contact ask refer obtain request provided available kept stored issued held given sent listed found located managed reset updated rotated same unique their our his her its none na tbd blank leave empty unknown different confidential secret sensitive private never always only also then than so but per via using use uses should would could might do does did done any all each every other another new old current previous there here where what how why yes optional mandatory default custom strong weak long short valid invalid expired active inactive".split(/\s+/)));
var DESCRIBING = /(?:ed|ing|able|ible|al|ive|ous|ly|ent|ant|ful|less|ic|ary|tion|ment)$/i;
var INSTRUCTION = /^(?:see|ask|rotate|change|use|enter|set|keep|contact|store|request|never|do|choose|create|update|reset|write|replace|type)$/i;
var SURE_HEAD = /(pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot[ _-]de[ _-]passe|(?<![A-Za-z])clave|(?:master|licen[cs]e|encryption|recovery|signing)[ _-]?keys?|access[ _-]key(?![ _-]?code)|api[ _-]?keys?|private[ _-]?key|secret[ _-]?(?:access[ _-]?)?key|(?:network|wi-?fi|wpa2?|wlan)[ _-]key|secret|(?:(?:access|auth|refresh|bearer)[ _-]?)?token|credentials?)(?![a-z])/i;
var ACCESS_WORD = String.raw`(?:access|door|gate|alarm|lock|safe|key[ -]?pad|entry|security|wi-?fi|panel|vault|padlock|key[ -]?safe|lockbox|unlock|override|admin|engineer|supervisor)`;
var codeHead = lazy(() => new RegExp(String.raw`(?<![A-Za-z])(?:${ACCESS_WORD}(?:[ _-]|[ \t]{0,3}[-–—][ \t]{0,3})(?:key[ -]?code|code|combination|combo|pin)s?|key-?codes?|(?:code|combination|pin)[ \t]+(?:for|to|of)[ \t]+(?:the[ \t]+)?(?:[a-z]+[ \t]+){0,2}?${ACCESS_WORD}(?:[ \t]+(?:panel|keypad|box|door|gate|room|store|system)(?![a-z]))?(?:[ \t]+[A-Za-z0-9]{1,2}(?=[ \t]{0,3}[:=]))?)(?![a-z])`, "i"));
var PASS_CODE = /(?<![A-Za-z])pass[ -]?codes?(?![a-z])/i;
var PIN_HEAD = /(?<![A-Za-z])(?:PIN(?:[ -](?:code|number))?|[Pp]in[ -](?:code|number))(?![A-Za-z])/;
var COLON_CODE = /(?<![A-Za-z])(?:[Pp]in|[Cc]ombination(?:[ -]lock)?|(?:[Dd]oor|[Gg]ate|[Aa]larm|[Ss]afe|[Kk]ey[ -]?pad|[Ll]ockbox|DOOR|GATE|ALARM|SAFE))(?=["'”*_\x60]{0,3}[ \t]{0,4}[:=])/;
var codeFirst = lazy(() => new RegExp(String.raw`(?<![\d.,A-Za-z-])(\d{3,10}[#*]?)[ \t]{1,3}(?:is|was)[ \t]{1,3}(?:the|our|your)[ \t]{1,3}(?:new[ \t]{1,3})?${ACCESS_WORD}[ _-](?:code|combination|pin)(?![a-z])`, "i"));
var VALUE_FIRST = /(?<![^\s:])([^\s|,;"'\x60]{6,100})[ \t]{1,3}(?:is|was)[ \t]{1,3}(?:the|our|your)[ \t]{1,3}(?:[a-z]{2,12}[ \t]{1,3})?(?:password|passcode|passphrase)(?![a-z])/i;
var CLOSE = String.raw`["'”’*_\x60\]]{0,3}[ \t]{0,4}(?:\([^)\n]{0,40}\)[ \t]{0,4}|\[[^\]\n]{0,30}\][ \t]{0,4})?(?:\/[ \t]{0,2}(?:PIN|user(?:name)?|login|key|pass[ -]?code|password)(?![A-Za-z])[ \t]{0,4})?`;
var QUALIFIER = String.raw`(?:[ \t]{0,4}(?<=[ \t])(?:used[ \t]{1,4})?(?:for|to|of|on|at|in)[ \t]{1,4}[^:=\n|.;!?]{1,60}?|,[ \t]{0,4}(?:the[ \t]{1,4})?(?:admin|user|root|operator|service|default|guest)(?:[ \t]{1,4}(?:account|user|login|panel))?)?`;
var SEPARATOR = String.raw`(\bis\b(?:[ \t]{1,4}now\b)?(?:[ \t]{0,4}:)?|(?:(?:has|have)[ \t]+been[ \t]+|was[ \t]+|will[ \t]+be[ \t]+)?(?:set|changed|reset|updated)[ \t]+to(?![A-Za-z])(?:[ \t]{0,4}:)?|was(?![A-Za-z])|would[ \t]{1,4}be(?![A-Za-z])|(?:\.[ \t]?){2,}[ \t]{0,4}:?|:=|=>|->|→|:|=|;|(?<=[ \t])[-–—](?=[ \t\r\n]|$))`;
var tail = lazy(() => new RegExp(CLOSE + String.raw`(?:${QUALIFIER}["'”’*_\x60]{0,3}[ \t]{0,4}${SEPARATOR})?[ \t]{0,8}(?:\*{1,2}[ \t]{0,4})?`, "iy"));
function afterLabel(text2, headEnd) {
  const re = tail();
  re.lastIndex = headEnd;
  const m = re.exec(text2);
  const at = m ? re.lastIndex : headEnd;
  const raw = (m?.[1] ?? "").toLowerCase();
  const separator = !raw ? "" : /^(?:is|has|have|was|will|would|set|changed|reset|updated)/.test(raw) ? "is" : raw;
  if (separator) {
    const rest = /[ \t*_]{0,8}\r?\n(?:[ \t]{0,40}\r?\n){0,4}[ \t]{0,12}(?:(?:[-*+]|>|\d{1,3}[.)])[ \t]{1,4})?(?:\*{1,2})?(?:(?:value|current|password|pw)[ \t]{0,4}[:=][ \t]{0,4})?/iy;
    rest.lastIndex = at;
    const n3 = rest.exec(text2);
    if (n3 && !/^[#|]/.test(text2.slice(rest.lastIndex, rest.lastIndex + 1))) return { at: rest.lastIndex, separator, nextLine: true };
  }
  return { at, separator, nextLine: false };
}
var strongShape = (v) => /\d/.test(v) || /[!@#$%^&*+=?~<>{}[\]\\]/.test(v) || /[a-z][A-Z]/.test(v);
var BLANK2 = /^(?:\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):|\$\(|<[^>\n]{0,60}>|\{\{[^}\n]{0,60}\}\}|\$\{[^}\n]{0,60}\}|\$[A-Z_][A-Z0-9_]{2,}\b)/;
var CODE_TEXT = /^[A-Za-z_$][\w$]*(?:\.[\w$]+)*[([]|<[A-Za-z_-]{1,30}>/;
function sureValue(text2, at, separator, head, nextLine) {
  const rest = text2.slice(at, at + 300);
  if (BLANK2.test(rest)) return null;
  const quoted = /^(["'“‘\x60])([^"'“”‘’\x60\n]{3,120})(["'”’\x60])/.exec(rest);
  const needsShape = /(?:key|secret|token|credentials?|clave)s?$/i.test(head);
  if (quoted) {
    const v = quoted[2];
    return prose().has(v.toLowerCase()) || PLACEHOLDER_VALUE.test(v) || BLANK2.test(v) || VARIABLE_NAME.test(v) || needsShape && !strongShape(v) ? null : [at + 1, at + 1 + v.length];
  }
  const m = /^[^\s|,;]{1,200}/.exec(rest);
  if (!m) return null;
  const token = m[0].replace(/[.:)\]"'”’\x60*]+$/, "");
  if (token.length < 3) return null;
  if (/^[*•·_x.\-–]+$/i.test(token) || PLACEHOLDER_VALUE.test(m[0]) || CODE_TEXT.test(token) || VARIABLE_NAME.test(token)) return null;
  const bare2 = token.toLowerCase();
  const after5 = rest.slice(token.length);
  const endsHere = /^[.!)\]"'”’\x60*]*[ \t]*(?:\r?$|\r?\n|\||,|;|\()/.test(after5) || /^\.[ \t]+[A-Z]/.test(after5);
  const phrase = /phrase/i.test(head);
  if (phrase && separator !== "is") {
    const line2 = /^[^\n|]{3,200}/.exec(rest)?.[0].replace(/[.;,)]?\s*$/, "") ?? "";
    const words = line2.split(/[ \t]+/);
    if (words.length >= 3 && words.length <= 10 && words.every((w) => /^[A-Za-z][A-Za-z-]*\d{0,4}$/.test(w)) && !INSTRUCTION.test(words[0]) && words.slice(1).every((w) => !prose().has(w.toLowerCase()))) return [at, at + line2.length];
  }
  if (prose().has(bare2)) return null;
  if (strongShape(token)) return [at, at + token.length];
  if (needsShape) return null;
  if (nextLine) return endsHere ? [at, at + token.length] : null;
  if (separator === "is") return endsHere && /^[A-Za-z]{4,}$/.test(token) && !DESCRIBING.test(token) ? [at, at + token.length] : null;
  return endsHere ? [at, at + token.length] : null;
}
var CODE_VALUE = /["'“\x60]?([#*]?\d(?:[ -]?\d){2,9}[#*]?)(?![\d.,]\d)(?![A-Za-z0-9])(?![ \t]{0,2}(?:mm|cm|Nm|kg|kN|bar|psi|°|%)(?![A-Za-z]))/y;
var PIN_VALUE = /["'“\x60]?(\d{3,8})(?![\d]|[.,]\d|[ \t]*(?:mm|cm|m\b|in\b|°|Nm|kg|kN|bar|psi|V\b|A\b|%))(?![A-Za-z])/y;
var enterCode = lazy(() => new RegExp(String.raw`(?<![A-Za-z])(?:enter|entering|type in|typing in|key in|keying in|punch in)(?:[ \t]{1,4}(?:the|this|a|your))?(?:[ \t]{1,4}${ACCESS_WORD})?[ \t]{1,4}code(?![a-z])[ \t]*(?:\bis\b[ \t]*|[:=][ \t]*)?([#*]?\d(?:[ -]?\d){2,7}[#*]?)(?![\d.,]\d)(?![A-Za-z0-9])`, "i"));
var MARKUP = /<([A-Za-z0-9_:.-]{0,40}(?:password|passwd|pwd|secret|token|api[_-]?key)[A-Za-z0-9_.-]{0,40})(?:[ \t][^<>\n]{0,100})?>([^<>\n]{3,200})<\/\1>/i;
var OPTION = /(?<![A-Za-z0-9-])--[a-z0-9-]{0,30}(?:password|passwd|pwd|secret|token|api-?key)[ \t]{1,4}(?!-)["']?([^\s"'|;&]{3,200})/i;
var MYSQL_P = /(?<![A-Za-z])mysql[a-z_]{0,12}(?![A-Za-z])[^\n]{0,200}?[ \t]-p([^\s'"-][^\s'"]{2,200})/;
var CURL_U = /(?<![A-Za-z])curl(?![A-Za-z])[^\n]{0,200}?[ \t](?:-u|--user)[ \t]{1,4}["']?[^\s:'"]{1,80}:([^\s'"]{1,200})/;
var SSHPASS = /(?<![A-Za-z])(?:sshpass|docker[ \t]{1,4}login(?![A-Za-z])[^\n]{0,160}?)[ \t]{1,4}-p[ \t]{0,4}["']?([^\s"'|;&-][^\s"'|;&]{2,200})/;
var NET_USE_BEFORE = /(?<![A-Za-z])net[ \t]{1,4}use(?![A-Za-z])[^\n]{0,200}?[ \t]([^\s/\\"'][^\s"']{2,200})[ \t]{1,4}\/user:/i;
var NET_USE_AFTER = /(?<![A-Za-z])net[ \t]{1,4}use(?![A-Za-z])[^\n]{0,200}?\/user:[^\s"']{1,80}[ \t]{1,4}([^\s/\\"'][^\s"']{2,200})/i;
var ENV_NAME2 = /(?<![A-Za-z0-9_])((?:[A-Z0-9]{0,30}_){0,6}(?:[A-Z0-9]{0,30}(?:SECRET|PASSWORD|PASSWD|TOKEN)(?!S)[A-Z0-9]{0,30}(?:_[A-Z0-9]{1,30}){0,6}|[A-Z0-9]{1,30}_KEY(?![A-Z0-9_])))[ \t]{0,4}[:=][ \t]{0,4}["']?([^\s"',;|]{3,200})/;
var COOKIE = /(?<![A-Za-z-])(?:set-)?cookie[ \t]{0,4}:[ \t]{0,4}([^\n]{6,2000})/i;
var PAIR = /(?<![A-Za-z])(credentials?|creds|log-?ins?)["'”*_\x60]{0,3}[ \t]{0,4}(?:[:=]|[-–—](?=[ \t]))[ \t]{0,8}\*{0,2}[^\s/|]{1,80}[ \t]{1,4}\/[ \t]{1,4}([^\s|,;]{3,200})/i;
var SHORT_HEAD = /(?<![A-Za-z])(?:pw|PW|Pw|Pass|PASS)["'”*_\x60]{0,3}[ \t]{0,4}[:=][ \t]{0,8}\*{0,2}([^\s|,;"']{6,100})/;
var HEAD_LINE = /(?:^|\n)[ \t]{0,3}(?:#{1,6}[ \t]{1,4})?(?:[^\n]{0,80}› )?(?:\*{1,2})?(?:(?:admin|user|root|login|default|new|wi-?fi|network|panel|hmi)[ \t]{1,3})?(?:password|passwd|passphrase|passcode|passwort|kennwort)s?(?:\*{1,2})?[ \t]{0,4}#{0,6}[ \t]{0,4}\r?(?=\n)/i;
var LONE_VALUE = /(?:[ \t\r]{0,40}\n){0,4}[ \t]{0,8}(?:(?:[-*+]|>)[ \t]{1,4})?(?:\*\*|\x60)?([^\s|\x60]{4,80}?)(?:\*\*|\x60)?[ \t]{0,4}\r?(?=\n|$)/y;
function loneValue(text2, at) {
  LONE_VALUE.lastIndex = at;
  const m = LONE_VALUE.exec(text2);
  if (!m) return null;
  const v = m[1];
  const bare2 = v.replace(/[.,:;!?]+$/, "");
  if (bare2.length < 4 || !notAWord(bare2) || prose().has(bare2.toLowerCase()) || BLANK2.test(v) || PLACEHOLDER_VALUE.test(v) || VARIABLE_NAME.test(v)) return null;
  const start = at + m[0].lastIndexOf(v);
  return [start, start + bare2.length];
}
var LIST_ITEM2 = /^[ \t]{0,12}(?:[-*+]|\d{1,3}[.)])[ \t]{1,4}/;
var SURE_LAST = /(?:pass[ _-]?words?|passwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot de passe|credentials|api[ _-]?keys?|(?:wi-?fi|network)[ _-]keys?|tokens?|secrets)$/i;
var CODE_LAST = /(?:(?:access|door|gate|alarm|lock|safe|keypad|key[ -]?pad|entry|security|panel|vault|unlock|override|admin|engineer|supervisor)[ _-](?:codes?|pins?|combinations?)|(?<![A-Za-z])PINs?)$/i;
var bareLabel = (s) => s.replace(/\([^)\n]{0,60}\)/g, "").replace(/[*_\x60#]/g, "").replace(/[\s:.]+$/, "").trim();
var PLURAL_FIRST = /^(?:passwords|passcodes|passphrases|credentials|api[ _-]?keys|tokens|secrets)(?![a-z])/i;
var SURE_LISTED = /^(?:password|passwd|passcode|passphrase|credential|api[ _-]?key|token|secret)[ _-](?:list|table|sheet|register)$/i;
var ABOUT = /(?<![a-z])(?:per|overview|polic(?:y|ies)|rules?|guides?|how|why|tips|of an?|and how|rotation|management|reset|history|statistics|usage|limits?|quotas?)(?![a-z])/i;
function isTheLabel(h) {
  const rest = h.replace(PLURAL_FIRST, "").replace(/^[ \t]*\d{1,4}(?![\p{L}\p{N}])/u, "").trim();
  if (!rest || /^[-_ ]*(?:list|table|sheet|register)(?:[ \t]+\d{1,4})?$/i.test(rest)) return true;
  const q = /^(?:[-–—:]|(?:for|of)(?![a-z]))[ \t]*(.*)$/i.exec(rest);
  return !!q && !ABOUT.test(rest) && q[1].split(/[ \t]+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length <= 4;
}
var AMBIGUOUS_AT_AN_END = /^(?:secrets|tokens)(?![a-z])|(?:secrets|tokens?)$/i;
var AMBIGUOUS_ALONE = /^(?:secrets|tokens?)(?:[ \t]+\d{1,4})?(?:[-_ \t]+(?:list|table|sheet|register)(?:[ \t]+\d{1,4})?)?$/i;
var UNAMBIGUOUS = /pass[ _-]?(?:words?|phrases?|codes?)|passwd|passwort|kennwort|contrase(?:ñ|n)a|mot de passe|credentials|api[ _-]?keys?|(?:wi-?fi|network)[ _-]keys?|(?<![A-Za-z])(?:access|auth|refresh|bearer|api)[ _-]?tokens?(?![a-z])/i;
var keyLabel = (label) => {
  const h = bareLabel(label);
  return /(?:api|access|licen[cs]e|encryption|recovery|signing|master|private|secret)[ -]?keys?|tokens?(?![a-z])/i.test(h) && !/pass[ -]?(?:words?|phrases?|codes?)|passwd|pwd|passwort|kennwort|contrase|mot de passe|log[ -]?ins?|credentials|(?<![A-Za-z])PINs?(?![a-z])/i.test(h);
};
var WHOSE = /^(?:(?:admin|administrator|user|operator|guest|service|engineer|maintenance|technician|supervisor|manager|root|hmi|plc|scada|panel|server|router|database|db|vpn|wi-?fi|network|system|plant|account)s?|switch(?:es)?|and|&)$/i;
var LOGIN_FORM = /(?<![A-Za-z])(?:log-?ins|log-?in[ _-](?:details|data|list|table|sheet))(?![A-Za-z])/i;
function loginList(h) {
  const m = LOGIN_FORM.exec(h);
  if (!m || ABOUT.test(h)) return false;
  const before = h.slice(0, m.index).split(/[ \t]+/).filter(Boolean);
  if (before.length > 3 || !before.every((w) => WHOSE.test(w))) return false;
  const rest = h.slice(m.index + m[0].length).replace(/^[ \t]*\d{1,4}(?![\p{L}\p{N}])/u, "").trim();
  if (!rest) return true;
  const q = /^(?:[-–—:]|(?:for|of)(?![a-z]))[ \t]*(.*)$/i.exec(rest);
  return !!q && q[1].split(/[ \t]+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length <= 4;
}
function headingLabel(heading) {
  if (heading.length > 120) return void 0;
  const h = bareLabel(heading).replace(/^\d{1,3}(?:\.\d{1,3}){0,4}[.)]?[ \t]+/, "");
  const weak = weakLabel(h);
  if (weak) return "weak";
  if (AMBIGUOUS_AT_AN_END.test(h) && !UNAMBIGUOUS.test(h)) return AMBIGUOUS_ALONE.test(h) ? "sure" : "listed";
  if (SURE_LAST.test(h) || SURE_LISTED.test(h) || /pass[ -]?(?:word|code)/i.test(h) && /log-?ins?$/i.test(h) || PLURAL_FIRST.test(h) && isTheLabel(h) || loginList(h)) return "sure";
  if (CODE_LAST.test(h)) return "code";
  return PLURAL_FIRST.test(h) ? "listed" : void 0;
}
var WEAK_WORD = /(?:^|(?<![A-Za-z]))(?:credentials?|certificates?|qualifications?)$|^(?:credentials|certificates|qualifications)(?![a-z])(?![ _-]{1,3}(?:policy|policies|rules?|resets?|management|requirements?|expiry|expiration|checks?|rotation|guidance|guides?|guidelines?|procedures?|handling|standards?|training|audits?|reviews?|manager)(?![a-z]))|^(?:credential|certificate|qualification)[ _-](?:list|table|sheet|register)$/i;
var STRONG_BESIDE = /pass[ _-]?(?:word|phrase|code)|passwd|pwd|log[ _-]?ins?|(?<![A-Za-z])(?:key|keys|token|tokens|secrets?|api|ssh|vpn|wi-?fi|network|admin|root|database|db|server|system|service accounts?)(?![A-Za-z])/i;
var weakLabel = (h) => WEAK_WORD.test(h) && !STRONG_BESIDE.test(h);
var COLON_END = /:[ \t*_]*\r?$/;
var BOLD_ALONE = /^[ \t]{0,3}(?:\*\*|__)([^\n*_]{1,80})(?:\*\*|__)[ \t]*\r?$/;
var boldTitle = (line2) => {
  const v = BOLD_ALONE.exec(line2)?.[1]?.trim();
  return v === void 0 || !/\s/.test(v) && notAWord(v) ? void 0 : v;
};
var leadInLine = (line2) => line2.length <= 160 && COLON_END.test(line2) || boldTitle(line2) !== void 0;
function leadLabel(line2) {
  if (line2.length > 160) return void 0;
  const bold = boldTitle(line2);
  if (bold !== void 0) return headingLabel(bold);
  if (!COLON_END.test(line2)) return void 0;
  const t = bareLabel(line2.replace(/^[ \t>]{0,8}(?:(?:[-*+]|\d{1,3}[.)])[ \t]{1,4})?/, ""));
  if (!t) return void 0;
  const h = headingLabel(t);
  if (h && h !== "listed") return h;
  if (codeHead().test(t)) return "code";
  if (weakLabel(t)) return "weak";
  if (SURE_HEAD.test(t)) return "sure";
  return /(?:phone|telephone|mobile)[ -]?numbers?|home address|addresses|dates? of birth|e-?mail addresses/i.test(t) ? "personal" : void 0;
}
var CUT = "";
var HEADING_LINE = /^[ \t]{0,3}(#{1,6})[ \t]/;
var FENCE = /^[ \t]{0,3}(?:\x60{3}|~{3})/;
var trimTail = (s) => {
  let i = s.length;
  while (i > 0 && " 	\r.;,".includes(s[i - 1])) i--;
  return s.slice(0, i);
};
var bodyOf = (line2) => trimTail(line2.replace(LIST_ITEM2, "").replace(/^[ \t>]+/, ""));
var firstWord = (line2) => (/[\p{L}\p{N}]+/u.exec(bodyOf(line2))?.[0] ?? "").toLowerCase();
var separatorAt = (body) => Math.max(body.lastIndexOf(":"), body.lastIndexOf("="), body.lastIndexOf(" - "), body.lastIndexOf(" \u2013 "), body.lastIndexOf(" \u2014 "));
var NAME_SEPARATOR = /->|=>|→|:(?!\/\/)|=|\||(?<=[ \t])(?:[-–—]|\/)(?=[ \t])/g;
var QUALIFIER_WORD = /^(?:old|new|current|previous|temp|temporary|initial|is|was|now)$/i;
var VALUE_LINK = /^(?:\/|\||&|->|=>|→|or|and|new|old|then)$/i;
var SYMBOL = /[!@#$%^&*+?]/;
var DIGIT_CODE = /[#*]?\d(?:[ -]?\d){2,9}[#*]?(?![\d.,]\d)(?![A-Za-z0-9])/y;
var NOT_SECRET = /^[.~]?\/[\w.\/-]*$|^~\/|[-_.]\*$|^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+=/;
var ID_LIKE = /^[\w-]+\/[\w.:-]+$/;
var NOTE_DELIMITER = /,(?=[ \t]|$)|;| #| \/\/| [-–—] | \/ |->|=>|→|:|=|\|/;
var STRONG_SYMBOL = /[!@#$%^&*+=?~{}\\£€§]/;
var JOINED_GROUPS = /^[A-Za-z0-9]+(?:[-._:\/][A-Za-z0-9]+)+$/;
var NOT_STRONG = /:\/\/|\]\(|^[.~]?\/|^~|^[A-Za-z]:\\|^\\\\|^www\.|^-|^[A-Za-z_][\w.-]*=|^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$|\.(?:txt|md|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|xml|ini|cfg|conf|log|zip|png|jpe?g|exe|dll|sh|py|js|ts|html?)$/i;
function strongSecret(v) {
  if (v.length < 8 || Number(/[a-z]/.test(v) && /[A-Z]/.test(v)) + Number(/\d/.test(v)) + Number(STRONG_SYMBOL.test(v)) < 2) return false;
  return !(JOINED_GROUPS.test(v) || NOT_STRONG.test(v) || DATE_OR_TIME.test(v) || BLANK2.test(v) || PLACEHOLDER_VALUE.test(v) || VARIABLE_NAME.test(v) || CODE_TEXT.test(v));
}
function strongPieces(text2, from) {
  const out = [];
  const token = /[^ \t\r]+/g;
  token.lastIndex = from;
  for (let m = token.exec(text2); m; m = token.exec(text2)) {
    const raw = m[0];
    if (raw.length > 200) continue;
    const value = raw.replace(/^(?:\*\*|__|[\x60"'“‘(\[]|(?:new|old|was|now|spare|backup|pw|password)[:=])+/i, "").replace(/(?:\*\*|__|[\x60"'”’.,;:)\]])+$/, "");
    if (strongSecret(value)) {
      const start = m.index + raw.indexOf(value);
      out.push({ start, end: start + value.length, value });
    }
  }
  return out;
}
var NAME_MARK = new RegExp(NAME_SEPARATOR.source);
var HARD_MARK = /->|=>|→|:(?!\/\/)|=|\|/;
var HOLDS_A_VALUE = /[\p{L}\p{N}!@#$%^&+?~]/u;
var blankNotes = (s) => s.includes("(") ? s.replace(/\([^()]{0,200}\)/g, (m) => " ".repeat(m.length)) : s;
var PLACEHOLDERS = /\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):[^\]\n]{0,120}\]/g;
function valueStart(body) {
  const open = blankNotes(body);
  let m = NAME_MARK.exec(open);
  if (m && /^[-–—/]$/.test(m[0]) && open.slice(0, m.index).split(/[ \t]+/).filter(Boolean).length > 8) m = HARD_MARK.exec(open);
  return m ? m.index + m[0].length : void 0;
}
function wholeValue(body, from) {
  let start = from;
  const head = body.slice(0, from);
  for (const mark of ["**", "__"]) if (body.startsWith(mark, start) && head.split(mark).length % 2 === 0) start += 2;
  const out = [];
  let inners = 0;
  const add = (a, b) => {
    const part = body.slice(a, b);
    const value = part.trim();
    if (!HOLDS_A_VALUE.test(value)) return;
    const at = a + part.indexOf(value);
    out.push({ start: at, end: at + value.length, value });
    const token = /[^ \t\r]+/g;
    for (let m = token.exec(value); m && inners < 64; m = token.exec(value)) {
      if (m[0].length > 200) continue;
      const inner = m[0].replace(/^(?:\*\*|__|[\x60"'“‘(\[])+/, "").replace(/(?:\*\*|__|[\x60"'”’.,;:)\]])+$/, "");
      if (inner.length >= 6 && inner !== value && notAWord(inner)) {
        const i = at + m.index + m[0].indexOf(inner);
        out.push({ start: i, end: i + inner.length, value: inner });
        inners++;
      }
    }
  };
  let last = start;
  for (const m of body.matchAll(PLACEHOLDERS)) {
    if (m.index < start) continue;
    add(last, m.index);
    last = m.index + m[0].length;
  }
  add(last, body.length);
  return out;
}
var USER_WORD = /^(?:admin|administrator|user|username|root|operator|service|guest|login|superuser|supervisor|engineer|maintenance|sysadmin|dba|manager|technician|pw|pwd|pass|password)$/i;
var UNIT_FIGURE = /^[+\-±]?\d+(?:[.,]\d+)?(?:m?bar|psi|k?Pa|MPa|[mk]?V|mA|[mk]?W|Nm|kNm|mm2?|cm|km|kg|Hz|kHz|rpm|ms|min|°C|%|[KMG]bps|[KMG]B)$|^\d{1,3}[AVW]$/i;
var BARE_MARK = /^(?:[/|\\&,;:=]+|[-–—]+|->|=>|→)$/;
function pairedPassword(open, from) {
  const token = /[^ \t\r]+/g;
  token.lastIndex = from;
  const found = [];
  let marked = false;
  for (let m = token.exec(open); m; m = token.exec(open)) {
    if (BARE_MARK.test(m[0])) {
      if (found.length) marked = true;
      continue;
    }
    if (found.length === 6 || m[0].length > 200) return void 0;
    if (found.length && /[,:=/|]$/.test(open.slice(0, found[found.length - 1].end + 1))) marked = true;
    const value = m[0].replace(/^(?:\*\*|__|[\x60"'“‘(\[])+/, "").replace(/(?:\*\*|__|[\x60"'”’.,;:)\]])+$/, "");
    const start = m.index + m[0].indexOf(value);
    if (value) found.push({ value, start, end: start + value.length });
  }
  const last = found[found.length - 1];
  if (found.length < 2 || !last) return void 0;
  const before = found.slice(0, -1).map((f) => f.value);
  if (!(before.every((w) => USER_WORD.test(w)) || before.length === 1 && marked && new RegExp("^\\p{L}+$", "u").test(before[0]))) return void 0;
  const v = last.value;
  if (v.length < 4 || !notAWord(v) || v.includes("://") || UNIT_FIGURE.test(v) || DATE_OR_TIME.test(v) || NOT_SECRET.test(v) || BLANK2.test(v) || PLACEHOLDER_VALUE.test(v) || VARIABLE_NAME.test(v) || CODE_TEXT.test(v)) return void 0;
  return last;
}
function valuePieces(body, code, read2) {
  const text2 = body.length > 400 ? body.slice(0, 400) : body;
  const open = text2.includes("(") ? text2.replace(/\([^()]{0,200}\)/g, (m) => " ".repeat(m.length)) : text2;
  const seps = [];
  for (const m of open.matchAll(NAME_SEPARATOR)) {
    seps.push({ at: m.index, end: m.index + m[0].length, mark: m[0] });
    if (seps.length >= 8) break;
  }
  const token = /[^ \t\r]+/g;
  const at = (from) => {
    token.lastIndex = from;
    let m = token.exec(text2);
    for (let i = 0; i < 2 && m && QUALIFIER_WORD.test(m[0]); i++) m = token.exec(text2);
    if (!m) return void 0;
    const raw = m[0];
    const value = raw.replace(/^(?:\*\*|__|[\x60"'“‘(])+/, "").replace(/(?:\*\*|__|[\x60"'”’.,;:)])+$/, "");
    const start = m.index + raw.indexOf(value);
    if (code) {
      DIGIT_CODE.lastIndex = start;
      const d = DIGIT_CODE.exec(text2);
      return d ? { start, end: start + d[0].length, value: d[0] } : void 0;
    }
    if (value.length < 4 || value.includes("://") || value.includes("`") || /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+(?:\(|$)|\(\)/.test(value) || CODE_TEXT.test(value) || NOT_SECRET.test(value)) return void 0;
    if (DATE_OR_TIME.test(value) || BLANK2.test(value) || PLACEHOLDER_VALUE.test(value) || VARIABLE_NAME.test(value) || prose().has(value.toLowerCase()) || !notAWord(value)) return void 0;
    return { start, end: start + value.length, value };
  };
  const words = (from, to) => open.slice(from, to).split(/[ \t]+/).filter(Boolean).length;
  const out = [];
  let first = at(0);
  const name2 = seps[0];
  if (first && !code) {
    const alone = !name2 && !text2.slice(first.end).replace(/[\x60"'”’*_.,;:)\]]+/g, "").trim();
    const shaped = SYMBOL.test(first.value) || !(name2 && !/^[-–—/]$/.test(name2.mark)) && (/\d/.test(first.value) || !name2 && text2.slice(first.end).split(/[ \t]+/).filter(Boolean).length <= 3);
    if (!alone && !(shaped && !ID_LIKE.test(first.value) && (!name2 || /^[-–—/]$/.test(name2.mark) || SYMBOL.test(first.value)) && open.slice(first.end).split(NOTE_DELIMITER, 1)[0].trim().split(/[ \t]+/).filter(Boolean).length <= 3)) first = void 0;
  } else if (first && name2 && !/^[-–—/]$/.test(name2.mark)) first = void 0;
  if (first) out.push(first);
  if (!(first && SYMBOL.test(first.value)) || name2 && !/^[-–—/]$/.test(name2.mark)) {
    if (name2 && words(0, name2.at) <= 8 && !VARIABLE_NAME.test(text2.slice(0, name2.at).trim()) && (name2.mark !== "/" || USER_LIKE.test(text2.slice(0, name2.at)))) {
      const v = at(name2.end);
      if (v && !out.some((o) => o.start === v.start)) out.push(v);
    }
  }
  const free = (p) => !out.some((o) => p.start < o.end && p.end > o.start);
  if ((read2 || !out.length) && body.length <= 160 && !body.includes("://")) {
    const cut2 = Math.max(body.lastIndexOf(":"), body.lastIndexOf("="), body.lastIndexOf(" - "), body.lastIndexOf(" \u2013 "), body.lastIndexOf(" \u2014 "));
    if (cut2 >= 0) {
      const tail3 = body.slice(cut2 + 1).replace(/^[ \t\-–—]+/, "");
      if (!/\s/.test(tail3)) {
        const v = at(body.length - tail3.length);
        if (v && free(v)) out.push(v);
      }
    }
  }
  if (read2 && name2 && /^[-–—/]$/.test(name2.mark)) {
    const own = seps.find((x) => !/^[-–—/]$/.test(x.mark));
    if (own && words(name2.end, own.at) <= 8) {
      const v = at(own.end);
      if (v && free(v)) out.push(v);
    }
  }
  for (let i = 0; i < 4 && out.length; i++) {
    token.lastIndex = out[out.length - 1].end;
    let link = token.exec(text2);
    if (link && !VALUE_LINK.test(link[0])) link = token.exec(text2);
    if (!link || !VALUE_LINK.test(link[0])) break;
    const v = at(link.index + link[0].length);
    if (!v || !free(v)) break;
    out.push(v);
  }
  if (read2 && !code && (name2 || read2 === "cell")) {
    const p = pairedPassword(open, read2 === "cell" && !name2 ? 0 : name2.end);
    if (p && free(p)) out.push(p);
  }
  if (read2 && !code && (name2 || read2 === "cell")) {
    for (const p of strongPieces(body, read2 === "cell" ? 0 : name2.end)) if (free(p)) out.push(p);
  }
  return out;
}
var isEntry = (body) => {
  const at = separatorAt(body);
  return at > 0 && /^[^\s]+$/.test(body.slice(at + 1).replace(/^[ \t\-–—]+/, "")) || valuePieces(body, false).length > 0 || valuePieces(body, true).length > 0;
};
var nameWords = (body) => body.split(/->|=>|→|:|=|\||[ \t][-–—/][ \t]/, 1)[0].trim().split(/[ \t]+/).length;
var isProse = (line2, body) => {
  const words = body.split(/\s+/).length;
  return words >= 8 && !body.includes(":") || words >= 3 && /[.?!]["'”’)\]*_]{0,3}$/.test(line2.trimEnd());
};
function groupedList(b, next) {
  if (!next.trim()) return false;
  if (leadInLine(next)) return leadLabel(next) === void 0;
  const item = LIST_ITEM2.test(next);
  const body = bodyOf(next);
  if (b.list === void 0) return item || isEntry(body);
  return item === b.list && isEntry(body) && (b.named ? separatorAt(body) > 0 && (firstWord(next) === b.first || nameWords(body) === b.words) : separatorAt(body) <= 0 || valuePieces(body, false)[0]?.start === 0);
}
function endsBlock(b, line2, next, paragraph) {
  if (line2 === CUT) {
    b.blank = true;
    return false;
  }
  if (!line2.trim()) {
    b.blank = true;
    return false;
  }
  const h = HEADING_LINE.exec(line2);
  if (h) {
    if (b.level === 0 || h[1].length <= b.level) return true;
    delete b.list;
    delete b.named;
    delete b.first;
    b.blank = false;
    return false;
  }
  if (FENCE.test(line2)) return true;
  if (line2.trimStart().startsWith("|")) {
    if (b.level === 0) {
      if (b.list !== void 0) return true;
      b.table = true;
    }
    return false;
  }
  const item = LIST_ITEM2.test(line2);
  const word2 = firstWord(line2);
  if (leadInLine(line2)) {
    if (boldTitle(line2) === void 0 && (item && b.list !== false || word2 !== "" && (word2 === b.first || word2 === firstWord(next())))) {
      b.blank = false;
      b.grouped = true;
      return false;
    }
    if (leadLabel(line2) === void 0 && groupedList(b, next())) {
      b.blank = false;
      b.grouped = true;
      return false;
    }
    return true;
  }
  const body = bodyOf(line2);
  if (b.level === 0) {
    if (b.table) return true;
    if (b.blank && b.seen && b.list !== true) {
      const bare2 = !b.named && !/\s/.test(body);
      if (b.grouped || b.spaced && !b.tight ? b.list === false && !(bare2 || separatorAt(body) > 0) : !(bare2 || valueStart(body) !== void 0 && furtherList(paragraph?.() ?? [line2]))) return true;
    }
    if (!(item && b.list !== false) && !isEntry(body) && isProse(line2, body)) {
      const named = !b.blank && separatorAt(body) > 0;
      if (named && b.list === false && b.named && (word2 === b.first || nameWords(body) === b.words)) {
        b.first = word2;
        b.tight = true;
        return false;
      }
      if (b.list !== void 0) return true;
      b.intro = (b.intro ?? 0) + 1;
      return b.intro > 2 && !(named && nameWords(body) <= 4);
    }
    if (b.list === true && !item && !/^[ \t]{2,}\S/.test(line2)) return true;
  }
  const learned = item || separatorAt(body) > 0 || !/\s/.test(body) || isEntry(body);
  if (learned) {
    if (b.list === void 0) {
      b.list = item;
      b.named = separatorAt(body) > 0;
    }
    b.first = word2;
    if (separatorAt(body) > 0) b.words = nameWords(body);
  }
  if (learned || valueStart(body) !== void 0) {
    if (!b.seen) {
      b.seen = true;
      if (b.blank) b.spaced = true;
    } else if (!b.blank) b.tight = true;
    b.grouped = false;
  }
  b.blank = false;
  return false;
}
function furtherList(lines) {
  let entries = 0;
  let other = false;
  for (const line2 of lines) {
    const body = bodyOf(line2);
    if (!body) continue;
    const at = valueStart(body);
    const value = at === void 0 ? body : body.slice(at).trim();
    if (at !== void 0 && strongPieces(body, at).some((p) => !/^\+?[\d().-]+$/.test(p.value))) return true;
    if (/^(?:[^\s\/|]+[ \t]+[\/|][ \t]+)?[^\s]+$/.test(value) && !/@[\w-]+\.[\w.-]+[,.;]?$|^\+[\d().\/-]+$/.test(value)) entries++;
    else other = true;
  }
  return entries >= 2 && !other;
}
function paragraphAt(text2, at, most = 4e3) {
  const out = [];
  for (let from = at; from < text2.length && from < at + most; ) {
    const nl = text2.indexOf("\n", from);
    const stop = nl < 0 ? text2.length : nl;
    const line2 = text2.slice(from, stop);
    if (!line2.trim() || HEADING_LINE.test(line2)) break;
    out.push(line2);
    from = stop + 1;
  }
  return out;
}
var DATE_OR_TIME = /^(?:\d{1,4}([./-])\d{1,2}\1\d{1,4}|\d{1,2}:\d{2}(?::\d{2})?)$/;
function lineReader(text2, code, push, sure = false) {
  let found = 0;
  let declared = false;
  const take = (body, from, what = "line") => {
    const pieces = valuePieces(body, code, what);
    const part = !sure ? void 0 : what === "cell" ? 0 : valueStart(body);
    if (part !== void 0) pieces.push(...wholeValue(body, part));
    else if (sure) {
      const p = pairedPassword(blankNotes(body), 0);
      if (p) pieces.push(p);
    }
    for (const p of pieces) {
      push(from + p.start, from + p.end, !sure && USER_LIKE.test(body.slice(0, p.start)));
      found++;
    }
  };
  const read2 = (line2, lineAt2, after5) => {
    if (!line2.trim() || HEADING_LINE.test(line2) || SETEXT_UNDER.test(line2)) return;
    if (line2.trimStart().startsWith("|")) {
      if (SEPARATOR_LINE.test(line2)) return;
      const cells = cellsOfLine(line2);
      const nl = text2.indexOf("\n", after5);
      if (SEPARATOR_LINE.test(text2.slice(after5, nl < 0 ? text2.length : nl))) {
        declared = cells.some((c) => headerClass(normalizeHeader(c.text))?.class === "secret");
        return;
      }
      if (!declared) {
        for (let k = 1; k < cells.length; k++) if (sure || !notAValue(cells[k].text, normalizeHeader(cells[0].text))) take(cells[k].text, lineAt2 + cells[k].start, "cell");
      }
      return;
    }
    if (leadInLine(line2)) return;
    const mark = LIST_ITEM2.exec(line2)?.[0] ?? /^[ \t]{0,12}(?:>[ \t]{0,4})?/.exec(line2)[0];
    take(trimTail(line2.slice(mark.length)), lineAt2 + mark.length);
  };
  return { read: read2, found: () => found };
}
var USER_LIKE = /(?<![A-Za-z])(?:admin|administrator|user\d{0,3}|username|root|operator|service|guest|login|superuser|supervisor|engineer|maintenance|sysadmin|dba|manager|technician|hmi|plc|panel|server|router|switch|database|db|vpn|wi-?fi|account)(?![A-Za-z])/i;
var SETEXT_UNDER = /^[ \t]{0,3}(?:={3,}|-{3,})[ \t]*\r?$/;
var setextDepth = (line2, under) => SETEXT_UNDER.test(under) && line2.trim() && !LIST_ITEM2.test(line2) && !/^[ \t]*[#|>]/.test(line2) && !SETEXT_UNDER.test(line2) ? under.includes("=") ? 1 : 2 : 0;
function underLabel(text2, from, code, level, push, sure) {
  let at = from;
  let parted = false;
  const block = { level };
  const lines = lineReader(text2, code, push, sure);
  const next = () => /[^\n]*\S[^\n]*/.exec(text2.slice(at, at + 400))?.[0] ?? "";
  while (at < text2.length) {
    const nl = text2.indexOf("\n", at);
    const stop = nl < 0 ? text2.length : nl;
    const line2 = text2.slice(at, stop);
    const lineAt2 = at;
    at = stop + 1;
    const depth = setextDepth(line2, lineAfter(text2, at));
    if (depth && (level === 0 || depth <= level)) {
      at = lineAt2;
      break;
    }
    if (endsBlock(block, line2, next, () => paragraphAt(text2, lineAt2))) {
      at = lineAt2;
      parted = !!block.blank && !!block.seen && !leadInLine(line2);
      break;
    }
    lines.read(line2, lineAt2, at);
  }
  return { found: lines.found(), to: at, parted: parted && level === 0 };
}
function firstAfterList(text2, at, push) {
  let lineAt2 = at;
  for (const line2 of paragraphAt(text2, at, Infinity)) {
    const mark = LIST_ITEM2.exec(line2)?.[0] ?? /^[ \t]{0,12}(?:>[ \t]{0,4})?/.exec(line2)[0];
    if (!line2.trimStart().startsWith("|") && !leadInLine(line2)) {
      const body = trimTail(line2.slice(mark.length));
      const part = valueStart(body);
      if (part !== void 0) for (const p of wholeValue(body, part)) push(lineAt2 + mark.length + p.start, lineAt2 + mark.length + p.end);
    }
    lineAt2 += line2.length + 1;
  }
}
var lineAfter = (text2, at) => {
  const nl = text2.indexOf("\n", at);
  return text2.slice(at, nl < 0 ? Math.min(text2.length, at + 200) : nl);
};
function inReach(text2, from, code, level, push) {
  let at = from;
  const lines = lineReader(text2, code, push);
  while (at < text2.length) {
    const nl = text2.indexOf("\n", at);
    const stop = nl < 0 ? text2.length : nl;
    const line2 = text2.slice(at, stop);
    const h = HEADING_LINE.exec(line2);
    const depth = h ? h[1].length : setextDepth(line2, lineAfter(text2, stop + 1));
    if (depth && (level === 0 || depth <= level)) break;
    lines.read(line2, at, stop + 1);
    at = stop + 1;
  }
  return at;
}
var SEPARATOR_LINE = /^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t\r]*$/;
function walker(text2, push) {
  const done = {};
  const reached = {};
  return (from, kind, level = 0) => {
    const w = done[kind] ??= { from: 0, to: 0, found: 0 };
    if (from >= w.from && from < w.to) return w.found;
    const code = kind === "code";
    const u = underLabel(text2, from, code, level, (start2, end2, user) => push(start2, end2, kind === "weak" ? user ? "sure" : "listed" : kind === "keys" ? "sure" : kind), kind === "sure");
    done[kind] = { from, to: u.to, found: u.found };
    if (kind === "sure" && u.parted) firstAfterList(text2, u.to, (a, b) => push(a, b, "listed"));
    const r = reached[kind] ??= { from: 0, to: 0 };
    const covered = u.to >= r.from && u.to < r.to;
    const start = covered ? r.to : u.to;
    const end = inReach(text2, start, code, level, (a, b) => push(a, b, "listed"));
    reached[kind] = { from: covered ? r.from : start, to: end };
    return u.found;
  };
}
var notAWord = (v) => /\d|[!@#$%^&*+=?~<>{}[\]\\]/.test(v) || /.[A-Z]/.test(v) && /[a-z]/.test(v);
function listValues(text2, at, kind, under) {
  const first = text2.lastIndexOf("\n", at - 1) + 1;
  const isList = LIST_ITEM2.test(text2.slice(first, at));
  return under(first, kind) > 0 || isList;
}
var SETEXT_HEADING = /^([^\n]{1,120})\r?\n([ \t]{0,3}(?:={3,}|-{3,})[ \t]*)\r?$/m;
var LABEL_LINE = /^(?:[^\n]{0,158}:[ \t*_]{0,6}|[ \t]{0,3}#{1,6}[ \t][^\n]{0,120}|[ \t]{0,3}(?:\*\*|__)[^\n*_]{1,80}(?:\*\*|__)[ \t]*)\r?$/m;
var SPACED = /[ \t]{1,4}(?![[(<{$-])([^\s|,;"'\x60]{6,100})/y;
var cellLabel = (cell) => {
  const d = headerClass(normalizeHeader(cell));
  return d?.class === "secret" ? { kind: d.kind, rule: d.rule } : void 0;
};
function secretRows(text2, out) {
  let at = 0;
  for (const line2 of text2.split("\n")) {
    const lineAt2 = at;
    at += line2.length + 1;
    const t = line2.trim();
    if (!t.startsWith("|") || !t.endsWith("|")) continue;
    const cells = cellsOfLine(line2);
    if (cells.length < 2) continue;
    const d = cellLabel(cells[0].text);
    if (!d) continue;
    if (cells.slice(1).every((c) => !/\d/.test(c.text) && /^[A-Z][a-z]+(?: [a-z]+){0,3}$/.test(c.text))) continue;
    for (let k = 1; k < cells.length; k++) {
      const v = cells[k];
      if (!v.text || v.text.length < 3 || prose().has(v.text.toLowerCase()) || notAValue(v.text, normalizeHeader(cells[0].text)) || /^\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):|^[-:]+$|\s\w+\s\w+/.test(v.text)) continue;
      if (k > 1 && (/\s/.test(v.text) || !notAWord(v.text) || DATE_OR_TIME.test(v.text))) continue;
      out.push({ class: "secret", ...d, start: lineAt2 + v.start, end: lineAt2 + v.end });
    }
  }
}
function cellsOfLine(line2) {
  const cells = [];
  let from = 0;
  let first = true;
  for (let i = 0; i <= line2.length; i++) {
    if (i < line2.length && (line2[i] !== "|" || line2[i - 1] === "\\")) continue;
    const raw = line2.slice(from, i);
    const lead = raw.length - raw.trimStart().length;
    const text2 = raw.trim();
    const edge = first && !text2 || i === line2.length && !text2;
    if (!edge) cells.push({ text: text2, start: from + lead, end: from + lead + text2.length });
    first = false;
    from = i + 1;
  }
  return cells;
}
var kindOfHead = (head) => /wi-?fi|network|wpa|wlan/i.test(head) ? "wifi-key" : /private/i.test(head) ? "private-key" : /key|token|secret/i.test(head) ? "api-key" : "password";
function labelled(text2, out) {
  const push = (kind, rule, start, end) => {
    out.push({ class: "secret", kind, rule, start, end });
  };
  const under = walker(text2, (start, end, found) => found === "listed" ? push("listed", "secret.listed", start, end) : push(found === "code" ? "access-code" : "password", found === "code" ? "secret.code" : "secret.labelled", start, end));
  each(SURE_HEAD, text2, (m) => {
    const head = m[1];
    const headEnd = m.index + m[0].length;
    if (/(?:«|\{\{|\$\{)[ \t]?$/.test(text2.slice(Math.max(0, m.index - 3), m.index))) return;
    const { at, separator, nextLine } = afterLabel(text2, headEnd);
    if (separator === ";" && !/pass|pwd/i.test(head)) return;
    if (separator && nextLine && /^credentials?$/i.test(head) && leadLabel(text2.slice(text2.lastIndexOf("\n", m.index) + 1, text2.indexOf("\n", headEnd) < 0 ? text2.length : text2.indexOf("\n", headEnd))) === "weak") {
      listValues(text2, at, "weak", under);
      return;
    }
    if (separator && nextLine && listValues(text2, at, keyLabel(text2.slice(text2.lastIndexOf("\n", m.index) + 1, headEnd)) ? "keys" : "sure", under)) return;
    if (separator) {
      let from = at;
      if (/(?:user(?:name)?|login)[ \t]{0,2}\/[ \t]{0,2}$/i.test(text2.slice(Math.max(0, m.index - 16), m.index))) {
        const pair = /[^\s/|]{1,80}[ \t]{0,4}\/[ \t]{0,4}/y;
        pair.lastIndex = at;
        if (pair.exec(text2)) from = pair.lastIndex;
      }
      const span = sureValue(text2, from, separator, head, nextLine);
      if (span) {
        push(kindOfHead(head), "secret.labelled", span[0], span[1]);
        const rest = /[^\n]{0,400}?(?=\n| \||$)|[^\n]{0,400}/y;
        rest.lastIndex = span[1];
        const more = rest.exec(text2)[0];
        for (const p of strongPieces(more, /^[^ \t\r]*/.exec(more)[0].length)) push(kindOfHead(head), "secret.labelled", span[1] + p.start, span[1] + p.end);
      }
    } else if (/pass/i.test(head)) {
      SPACED.lastIndex = headEnd;
      const s = SPACED.exec(text2);
      if (!s) return;
      const v = s[1].replace(/[.:)\]}>”’*!?]+$/, "");
      const start = headEnd + s[0].length - s[1].length;
      if (v.length >= 6 && (/[A-Za-z]/.test(v) && /[\d!@#$%^&*+=~]/.test(v) || /[a-z][A-Z]/.test(v)) && !/^\d+-?(?:day|digit|char|bit)/i.test(v) && !PLACEHOLDER_VALUE.test(v)) push("password", "secret.labelled", start, start + v.length);
    }
  });
  const has = (re) => re.test(text2);
  const passWord = has(/pass/i);
  const codeWord = has(/code|combination|combo|pins?(?![a-z])/i);
  if (passWord) each(PASS_CODE, text2, (m) => {
    const { at } = afterLabel(text2, m.index + m[0].length);
    CODE_VALUE.lastIndex = at;
    const v = CODE_VALUE.exec(text2);
    if (v) push("password", "secret.labelled", at + v[0].length - v[1].length, at + v[0].length);
  });
  for (const [kind, head, value, needs] of [...codeWord ? [["access-code", codeHead(), CODE_VALUE, false]] : [], ...has(/pin(?![a-z])/i) ? [["pin", PIN_HEAD, PIN_VALUE, true]] : []]) each(head, text2, (m) => {
    const { at, separator, nextLine } = afterLabel(text2, m.index + m[0].length);
    if (needs && separator !== "is" && separator !== ":" && separator !== "=") return;
    if (separator && nextLine && listValues(text2, at, "code", under)) return;
    value.lastIndex = at;
    const v = value.exec(text2);
    if (!v) return;
    const end = at + v[0].length;
    push(kind, "secret.code", end - v[1].length, end);
  });
  if (has(/code/i) && has(/enter|typ|key|punch/i)) each(enterCode(), text2, (m) => {
    const [start, end] = groupSpan(m);
    push("access-code", "secret.code", start, end);
  });
  if (has(/[:=]/)) each(COLON_CODE, text2, (m) => {
    const { at, separator, nextLine } = afterLabel(text2, m.index + m[0].length);
    if (separator !== ":" && separator !== "=") return;
    if (nextLine) return;
    CODE_VALUE.lastIndex = at;
    const v = CODE_VALUE.exec(text2);
    if (v) push("access-code", "secret.code", at + v[0].length - v[1].length, at + v[0].length);
  });
  if (codeWord && has(/\d{3}/)) each(codeFirst(), text2, (m) => push("access-code", "secret.code", m.index, m.index + m[1].length));
  if (passWord) each(VALUE_FIRST, text2, (m) => {
    const v = m[1];
    if (/[A-Za-z]/.test(v) && /[\d!@#$%^&*+=~]/.test(v) && !BLANK2.test(v) && !PLACEHOLDER_VALUE.test(v)) push("password", "secret.labelled", m.index, m.index + v.length);
  });
  if (passWord || has(/kennwort/i)) each(HEAD_LINE, text2, (m) => {
    const span = loneValue(text2, m.index + m[0].length + 1);
    if (span) push("password", "secret.labelled", span[0], span[1]);
  });
  if (has(/cred|log-?in/i)) each(PAIR, text2, (m) => {
    if (/^[\x60[]/.test(m[2])) return;
    const v = m[2].replace(/[.:)\]"'*\x60]+$/, "");
    if (!strongShape(v) && !/^(?:credentials?|creds)$/i.test(m[1])) return;
    if (prose().has(v.toLowerCase()) || BLANK2.test(v) || PLACEHOLDER_VALUE.test(v)) return;
    const start = m.index + m[0].length - m[2].length;
    push("password", "secret.labelled", start, start + v.length);
  });
  if (passWord || has(/pw/i)) each(SHORT_HEAD, text2, (m) => {
    const v = m[1].replace(/[.:)\]*\x60]+$/, "");
    if (v.length < 6 || !/[A-Za-z]/.test(v) || !/[\d!@#$%^&*+=~]/.test(v) || BLANK2.test(v) || PLACEHOLDER_VALUE.test(v)) return;
    const start = m.index + m[0].length - m[1].length;
    push("password", "secret.labelled", start, start + v.length);
  });
  if (has(/SECRET|PASSWORD|PASSWD|TOKEN|_KEY/)) each(ENV_NAME2, text2, (m) => {
    const name2 = m[1];
    const v = m[2].replace(/[.)\]}>]+$/, "");
    if (BLANK2.test(v) || PLACEHOLDER_VALUE.test(v) || VARIABLE_NAME.test(v) || CODE_TEXT.test(v) || prose().has(v.toLowerCase())) return;
    if (!(/PASSWORD|PASSWD/.test(name2) || /[A-Za-z]/.test(v) && (strongShape(v) || v.length >= 16))) return;
    const start = m.index + m[0].length - m[2].length;
    push("password", "secret.labelled", start, start + v.length);
  });
  if (has(/cookie/i)) each(COOKIE, text2, (m) => {
    const whole = m[1];
    const base = m.index + m[0].length - whole.length;
    const pair = /([A-Za-z0-9_.-]{1,60})=([^;\s"']{6,})/g;
    for (let p = pair.exec(whole); p; p = pair.exec(whole)) if (!/^(?:path|domain|expires|max-age|samesite)$/i.test(p[1]) && !BLANK2.test(p[2]) && !PLACEHOLDER_VALUE.test(p[2])) push("token", "secret.auth-header", base + p.index + p[1].length + 1, base + p.index + p[0].length);
  });
  const commands = [[MARKUP, has(/<\//)], [OPTION, has(/--/)], [MYSQL_P, has(/mysql/)], [CURL_U, has(/curl/)], [SSHPASS, has(/sshpass|docker/)], [NET_USE_BEFORE, has(/\/user:/i)], [NET_USE_AFTER, has(/\/user:/i)]];
  for (const [re, may] of commands) if (may) each(re, text2, (m) => {
    const group = re === MARKUP ? 2 : 1;
    const v = m[group].replace(/[.,:)\]]+$/, "");
    if (BLANK2.test(v) || PLACEHOLDER_VALUE.test(v) || CODE_TEXT.test(v) || prose().has(v.toLowerCase())) return;
    const start = re === MARKUP ? m.index + m[0].lastIndexOf("</") - m[group].length : re === NET_USE_BEFORE ? m.index + m[0].lastIndexOf(m[group]) : m.index + m[0].length - m[group].length;
    push("password", "secret.labelled", start, start + v.length);
  });
  if (has(/pass|pwd|secret|token|cred|key|code|pin|combination|kennwort|contrase|clave|certif|qualif|log-?in/i)) each(LABEL_LINE, text2, (m) => {
    const line2 = m[0].replace(/\r$/, "");
    const heading = /^[ \t]{0,3}#{1,6}[ \t]+/.exec(line2);
    const tier = heading ? headingLabel(line2.slice(heading[0].length).replace(/[ \t#]+$/, "")) : leadLabel(line2);
    if (tier === "sure" || tier === "code" || tier === "weak" || tier === "listed") under(m.index + m[0].length + 1, tier === "sure" && keyLabel(heading ? line2.slice(heading[0].length) : line2) ? "keys" : tier, heading ? heading[0].trim().length : 0);
  });
  if (has(/^[ \t]{0,3}(?:={3,}|-{3,})[ \t]*\r?$/m)) each(SETEXT_HEADING, text2, (m) => {
    const depth = setextDepth(m[1], m[2]);
    const tier = depth ? headingLabel(m[1].trim()) : void 0;
    if (tier) under(m.index + m[0].length + 1, tier === "sure" && keyLabel(m[1].trim()) ? "keys" : tier, depth);
  });
  secretRows(text2, out);
}
var personalHeaders = lazy(() => new Map(Object.entries({
  "ssn": "us-ssn",
  "social security number": "us-ssn",
  "passport number": "passport",
  "passport no": "passport",
  "national insurance number": "national-id",
  "national id": "national-id",
  "date of birth": "date-of-birth",
  "dob": "date-of-birth",
  "birth date": "date-of-birth",
  "birthday": "date-of-birth",
  "address": "home-address",
  "home address": "home-address",
  "phone": "phone",
  "phone number": "phone",
  "telephone": "phone",
  "tel": "phone",
  "contact number": "phone",
  "cell phone": "phone",
  "mobile": "phone",
  "mobile number": "phone",
  "home phone": "phone",
  "email": "email",
  "e-mail": "email",
  "personal email": "email",
  "private email": "email"
})));
var SURE_HEADER = /(?:pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|secret|token|api[ _-]?keys?|private[ _-]?keys?|secret(?:[ _-]?access)?[ _-]?keys?|(?:network|wi-?fi|wpa2?|wlan)[ _-]keys?|credentials?)$/;
var codeHeader = lazy(() => new RegExp(String.raw`(?:^|[ _-])${ACCESS_WORD}[ _-](?:key[ -]?code|code|combination|combo|pin)s?$`));
function headerClass(header) {
  if (!header || header.length > 120) return void 0;
  const personal3 = personalHeaders().get(header);
  if (personal3) return { class: "personal", kind: personal3, rule: "structure.column" };
  if (header === "combination" || header === "safe combination") return { class: "secret", kind: "combination", rule: "structure.column" };
  const parts = header.split("/").map((x) => x.trim()).filter(Boolean);
  const sure = parts.find((x) => SURE_HEADER.test(x));
  if (sure) return { class: "secret", kind: kindOfHead(sure), rule: "structure.column" };
  if (parts.some((x) => x === "pin" || x === "pin code" || x === "pin number")) return { class: "secret", kind: "pin", rule: "secret.code" };
  if (parts.some((x) => codeHeader().test(x))) return { class: "secret", kind: "access-code", rule: "secret.code" };
  return void 0;
}
function notAValue(cell, header) {
  if (PLACEHOLDER_VALUE.test(cell) || /^[`"']?(?:\{\{|\$[({]|<)/.test(cell) || VARIABLE_NAME.test(cell) || /^`?[.~]?\/[\w.\/-]*`?$|^`\.[\w.\/-]+\/`$/.test(cell)) return true;
  return /[a-z0-9]_[a-z0-9]/.test(header) && (/\S\s+\S/.test(cell) || cell.length < 16 && !/[\d!@#$%^&*+=]/.test(cell));
}
var normalizeHeader = (h) => h.length > 200 ? "" : h.replace(/\\\|/g, "|").replace(/[*_\x60](?![A-Za-z0-9])|(?<![A-Za-z0-9])[*_\x60]/g, "").replace(/\([^)]*\)\s*$/, "").replace(/[:.\s]+$/, "").replace(/\s+/g, " ").trim().toLowerCase();
function luhnOk(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}
var CARD_PREFIX = /^(?:4(?:\d{12}|\d{15}|\d{18})|(?:5[1-5]\d{14})|(?:2(?:22[1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)\d{12})|3[47]\d{13}|3(?:0[0-5]|[68]\d)\d{11}|6(?:011|5\d\d)\d{12})$/;
var CARD = /(?<![A-Za-z0-9_])(?<![\d][.,])(?<!\.)(\d{13,19}|\d{4}([ -])\d{4}\2\d{4}\2\d{1,4}(?:\2\d{3})?|3[47]\d{2}([ -])\d{6}\3\d{5})(?![A-Za-z0-9_])(?![.,]\d)/;
var CARD_LABEL = /(?<![A-Za-z0-9_])(?:(?:credit|debit|payment|bank|company|corporate|purchasing|fuel|charge|prepaid)[ -]?cards?|visa|master[ -]?cards?|amex|american express|card[ -]?holder|(?<!(?:job|work|task|circuit|route|time)[ -])card[ -]?(?:number|no\.?)|PAN(?=[ \t"'*_\x60]{0,4}[:=|])|(?:refund(?:ed|s)?|paid|pay(?:ment)?s?|charged?|billed)(?![a-z])[^.\n|]{0,20}?(?<![a-z])(?:to|by|with|on|from) (?:the |a |your |my |our )?card)(?![A-Za-z0-9_])/i;
var NOT_A_CARD = /(?<![A-Za-z0-9])(?:serial|s\/n|lot|batch|part)(?![A-Za-z0-9])/i;
var cardHeaders = lazy(() => /* @__PURE__ */ new Set(["card no", "card number", "credit card", "credit card no", "credit card number", "debit card", "debit card no", "debit card number", "payment card", "payment card number", "bank card", "bank card number", "visa", "mastercard", "amex", "american express", "pan"]));
function after(list3, at) {
  let lo = 0;
  let hi = list3.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (list3[mid] > at) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
function cardLabels(text2) {
  const labels = [];
  const others = [];
  const lines = [0];
  each(CARD_LABEL, text2, (m) => labels.push(m.index + m[0].length));
  each(NOT_A_CARD, text2, (m) => others.push(m.index));
  for (let i = text2.indexOf("\n"); i >= 0; i = text2.indexOf("\n", i + 1)) lines.push(i + 1);
  const rows = /* @__PURE__ */ new Map();
  return (at) => {
    const end = labels[after(labels, at) - 1];
    if (end === void 0) return false;
    const line2 = lines[after(lines, at) - 1];
    if (end <= line2) return false;
    let row2 = rows.get(line2);
    if (row2 === void 0) {
      let i = line2;
      while (text2[i] === " " || text2[i] === "	") i++;
      rows.set(line2, row2 = text2[i] === "|");
    }
    if (!row2 && at - end > 40) return false;
    const other = others[after(others, end - 1)];
    return other === void 0 || other >= at;
  };
}
var IBAN_LENGTH = { AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SE: 24, SI: 19, SK: 24, SM: 27, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20 };
function ibanOk(compact) {
  if (IBAN_LENGTH[compact.slice(0, 2)] !== compact.length) return false;
  let rem = 0;
  for (const ch of compact.slice(4) + compact.slice(0, 4)) {
    const v = parseInt(ch, 36);
    if (Number.isNaN(v)) return false;
    rem = (v > 9 ? rem * 100 + v : rem * 10 + v) % 97;
  }
  return rem === 1;
}
var IBAN = /(?<![A-Za-z0-9_])[A-Z]{2}\d{2}(?: ?[A-Z0-9]){10,30}/;
var SSN = /(?<![A-Za-z0-9-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![A-Za-z0-9-]|\.\d)/;
var SSN_LABEL = /(?:\bSSN\b|\bS\.S\.N\.?|social[ -]security|\bsoc\.? sec\.?|taxpayer (?:id|identification)|\bITIN\b)/i;
var GOV_ID = /(?<![A-Za-z])(?:(passport)|(?:national (?:insurance|identity|id)(?: card)?|NI (?=number|no\b)|driver'?s? licen[cs]e|driving licen[cs]e))(?:[ \t]{0,3}(?:number|no\.?|#|id))?["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*:?|:|=|#|(?<=(?:number|no\.|#)[ \t]{0,4}))[ \t]{0,8}\*{0,2}((?=(?:[A-Z ]{0,6}\d){4})[A-Z0-9](?:[A-Z0-9 -]{4,18})[A-Z0-9])(?![A-Za-z0-9])/i;
var EMAIL = /(?<![A-Za-z0-9._%+/:-])[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.){1,6}(?!(?:png|jpe?g|gif|svg|webp|bmp|ico)(?![A-Za-z]))[A-Za-z]{2,24}(?![A-Za-z0-9-])(?!:[A-Za-z0-9_~.])/;
var MAILTO = /\bmailto:([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24})/i;
var PHONE_LABELLED = /(?<![A-Za-z])(?:(?:tel(?:ephone)?|phone|mobile|fax|whatsapp|cell ?phone)\b\.?(?:[ \t]{0,3}(?:number|no\.?|#))?["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*)?[:=]?|(?:home|cell)\b(?:[ \t]{0,3}(?:number|no\.?))?["'”*_\x60]{0,3}[ \t]{0,2}[:=])[ \t]{0,8}\*{0,2}((?:\+[ \t]?)?(?:\(\d{1,5}\)|\d)(?:[ .\-/]{0,2}(?:\(\d{1,5}\)|\d)){5,16})(?![A-Za-z0-9])/i;
var PHONE_INTL = /(?<![A-Za-z0-9_.+±/=-])\+(?:[1-9]\d{0,2}(?:[ .-]|(?=\())(?:\(\d{1,4}\)[ .-]?)?\d(?:[ .-]?\d){3,13}|[1-9]\d{7,14})(?![A-Za-z0-9]|[.,]\d)/;
var UNIT = /^[ \t]*(?:%|°|(?:kg|mm|cm|µm|Nm|kN|kW|MW|rpm|Hz|kHz|bar|mbar|psi|Pa|kPa|MPa|GPa|ms|ppm|ml|mA|kV|mV|counts?|pulses?|steps?|units?|m|t|g|s|l|L|N|J|K|V|A|W)(?![A-Za-z/]))/;
var HOME_ADDRESS = /(?<![A-Za-z])(?:home|postal|residential|private) address["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*:?|:|=)[ \t]{0,8}\*{0,2}((?=[^\n|]{0,80}\d)(?=[^\n|]{0,80}[A-Za-z])[^\n|;]{5,100}[^\n|;.,*\s])/i;
var MONTH = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)`;
var dob = lazy(() => new RegExp(String.raw`(?<![A-Za-z])(?:date of birth|birth[ -]?date|birthday|d\.o\.b\.?|DOB|born(?: on)?)["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*|[:=\-–][ \t]*)?\*{0,2}[ \t]{0,4}(\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?[ -]${MONTH}[ ,-]+\d{4}|${MONTH}[ ]\d{1,2}(?:st|nd|rd|th)?,?[ ]\d{4})(?![A-Za-z0-9])`, "i"));
var OCTET = String.raw`(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)`;
var IPV4 = String.raw`(?:${OCTET}\.){3}${OCTET}`;
var ipLabelled = lazy(() => new RegExp(String.raw`(?<![A-Za-z])(?:IP(?:v4)?(?:[ -]?(?:address|addr\.?))?|server address|gateway|DNS server)["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*|[:=][ \t]*)?\*{0,2}(${IPV4})(?![\d]|\.\d)`, "i"));
var ipPort = lazy(() => new RegExp(String.raw`(?<![\d.])(${IPV4}):\d{2,5}(?![\d])`));
var IPV6_LABELLED = /(?<![A-Za-z])IP(?:v6)?(?:[ -]?(?:address|addr\.?))?[ \t]{0,4}(?:\bis\b[ \t]*|[:=][ \t]*)((?:[0-9a-fA-F]{1,4}:){2,7}(?::|[0-9a-fA-F]{1,4})(?::[0-9a-fA-F]{1,4}){0,6})(?![0-9a-fA-F:])/i;
var NOBODY_IP = /^(?:127\.|0\.|255\.)/;
var digitsOf = (s) => s.replace(/\D/g, "");
function personal(text2, allow, out, inCardColumn) {
  let labelledCard;
  const push = (kind, rule, start, end) => {
    out.push({ class: "personal", kind, rule, start, end });
  };
  const digit = /\d/.test(text2);
  if (digit && /(?:\d[ -]?){12}\d/.test(text2)) each(CARD, text2, (m) => {
    const d = m[1].replace(/[ -]/g, "");
    if (!CARD_PREFIX.test(d) || !luhnOk(d)) return;
    const end = m.index + m[0].length;
    if (inCardColumn(m.index, end) || (labelledCard ??= cardLabels(text2))(m.index)) push("card", "personal.card", m.index, end);
  });
  if (/[A-Z]{2}\d{2}/.test(text2)) each(IBAN, text2, (m) => {
    const compact = m[0].replace(/ /g, "");
    const want = IBAN_LENGTH[compact.slice(0, 2)];
    if (!want || compact.length < want) return;
    let n3 = 0;
    let end = 0;
    for (; end < m[0].length && n3 < want; end++) if (m[0][end] !== " ") n3++;
    const after5 = text2[m.index + end];
    if (after5 !== void 0 && /[A-Za-z0-9]/.test(after5)) return;
    if (ibanOk(compact.slice(0, want))) push("iban", "personal.iban", m.index, m.index + end);
  });
  if (digit && /\d{3}-\d{2}-\d{4}/.test(text2)) each(SSN, text2, (m) => {
    const near = text2.slice(Math.max(0, m.index - 60), m.index);
    if (SSN_LABEL.test(near.slice(near.lastIndexOf("\n") + 1))) push("us-ssn", "personal.us-ssn", m.index, m.index + m[0].length);
  });
  if (digit && /passport|national|ni |driv/i.test(text2)) each(GOV_ID, text2, (m) => {
    const [start, end] = groupSpan(m, 2);
    push(m[1] ? "passport" : "national-id", m[1] ? "personal.passport" : "personal.national-id", start, end);
  });
  const domains = (allow.mailDomains ?? []).map((d) => d.toLowerCase().replace(/^@/, ""));
  const boxes = new Set((allow.roleMailboxes ?? []).map((b) => b.toLowerCase()));
  const mail = (value, start) => {
    const v = value.toLowerCase();
    const domain = v.slice(v.lastIndexOf("@") + 1);
    if (boxes.has(v) || domains.some((d) => domain === d || domain.endsWith("." + d))) return;
    push("email", "personal.email", start, start + value.length);
  };
  if (text2.includes("@")) {
    each(EMAIL, text2, (m) => mail(m[0], m.index));
    each(MAILTO, text2, (m) => {
      const [start] = groupSpan(m);
      mail(m[1], start);
    });
  }
  const numbers = new Set((allow.departmentNumbers ?? []).map(digitsOf));
  const phone = (value, start) => {
    const d = digitsOf(value);
    if (d.length < 7 || d.length > 15 || numbers.has(d)) return;
    if (!/^[0+(]/.test(value) && !/[ .\-/]/.test(value)) return;
    if (UNIT.test(text2.slice(start + value.length, start + value.length + 9))) return;
    if (value.startsWith("+") && d.length < 8) return;
    push("phone", "personal.phone", start, start + value.length);
  };
  if (digit && /tel|phone|mobile|fax|whatsapp|home|cell/i.test(text2)) each(PHONE_LABELLED, text2, (m) => {
    if (/^(?:cell|home)(?![ -]?phone)/i.test(m[0]) && !/^[+(0]/.test(m[1]) && !/(?:^|\D)\d{4,}$/.test(m[1])) return;
    const [start] = groupSpan(m);
    phone(m[1], start);
  });
  if (digit && text2.includes("+")) each(PHONE_INTL, text2, (m) => phone(m[0], m.index));
  if (digit && /birth|born|d\.o\.b|dob/i.test(text2)) each(dob(), text2, (m) => {
    const near = text2.slice(Math.max(0, m.index - 30), m.index);
    if (/^born/i.test(m[0]) && /(?:batch|lot|unit|part|order|tool|job|project|program)[^.\n]{0,16}$/i.test(near)) return;
    const [start, end] = groupSpan(m);
    push("date-of-birth", "personal.dob", start, end);
  });
  if (/address/i.test(text2)) each(HOME_ADDRESS, text2, (m) => {
    const [start, end] = groupSpan(m);
    push("home-address", "personal.address", start, end);
  });
  if (/ip/i.test(text2) || /gateway|server/i.test(text2)) for (const re of [ipLabelled(), IPV6_LABELLED]) each(re, text2, (m) => {
    if (NOBODY_IP.test(m[1])) return;
    const [start, end] = groupSpan(m);
    push("ip-address", "personal.ip", start, end);
  });
  if (digit && /\d\.\d{1,3}:\d/.test(text2)) each(ipPort(), text2, (m) => {
    if (NOBODY_IP.test(m[1])) return;
    push("ip-address", "personal.ip", m.index, m.index + m[1].length);
  });
}
var WINDOW = 65536;
var OVERLAP = 2048;
function windowed(text2, scanOne, out) {
  for (let from = 0; ; ) {
    let to = from + WINDOW;
    if (to < text2.length) {
      const nl2 = text2.slice(to - OVERLAP, to).lastIndexOf("\n");
      if (nl2 >= 0) to = to - OVERLAP + nl2 + 1;
    } else to = text2.length;
    for (const s of scanOne(from === 0 && to === text2.length ? text2 : text2.slice(from, to), from)) out.push(from ? { ...s, start: s.start + from, end: s.end + from } : s);
    if (to >= text2.length) return;
    const back = to - OVERLAP;
    const nl = text2.slice(back - OVERLAP, back).lastIndexOf("\n");
    from = nl >= 0 ? back - OVERLAP + nl + 1 : back;
  }
}
function patternSpans(text2, allow = {}, inCardColumn = () => false) {
  const out = [];
  if (text2.includes("-----")) privateKeys(text2, out);
  keyMaterial(text2, out);
  if (/sk[-_]|SK[0-9a-f]|rk_|gh[a-z]?_|github_pat_|hf_|AIza|AQ\.|xai-|gsk_|nar(?:job)?_|ncx_|ncsb_|nrl_|nb_|xox|AKIA|ASIA|eyJ|npm_|hooks\.slack|AccountKey=|whsec_|SG\.|glpat-|ya29\.|shp(?:at|ss|ca|pa)_|\.[A-Za-z0-9_-]{6}\.|:AA|pypi-|dop_v1_|r8_|pplx-|AGE-|key-|webhook/.test(text2)) shapedKeys(text2, out);
  if (text2.includes("sig=")) each(SAS_SIG, text2, (m) => {
    const [start, end] = groupSpan(m);
    out.push({ class: "secret", kind: "token", rule: "secret.key-shape", start, end });
  });
  if (text2.includes("://") && text2.includes("@")) each(URL_PASSWORD, text2, (m) => {
    const [start, end] = groupSpan(m, 1, 1);
    if (!/^\$\{?|^\*+$|^<|^\[SECRET/.test(m[1]) && !PLACEHOLDER_VALUE.test(m[1])) out.push({ class: "secret", kind: "password", rule: "secret.url-password", start, end });
  });
  if (text2.length >= 36 && /token|bearer|secret|key/i.test(text2)) bareTokens(text2, out);
  if (/authorization|bearer|x-/i.test(text2)) for (const re of [AUTH_HEADER, BASIC_HEADER, KEY_HEADER, BEARER]) each(re, text2, (m) => {
    const [start, end] = groupSpan(m);
    out.push({ class: "secret", kind: "token", rule: "secret.auth-header", start, end });
  });
  windowed(text2, (piece, offset) => {
    const found = [];
    if (/pass|pwd|pw|key|secret|token|code|combo|combination|pin|cred|certif|qualif|log-?in|cookie|docker|net[ \t]+use|kennwort|contrase|clave|passe|curl|mysql|door|gate|alarm|safe|keypad|lockbox/i.test(piece)) labelled(piece, found);
    personal(piece, allow, found, (start, end) => inCardColumn(start + offset, end + offset));
    return found;
  }, out);
  return out;
}

// src/redact/catalogue.ts
var CODE_RULE = "secret.code";
var LISTED_RULE = "secret.listed";
var isCodeTier = (rule) => rule === CODE_RULE || rule === LISTED_RULE;
var isSureCredential = (cls, rule) => cls === "secret" && !isCodeTier(rule);
var j = (...parts) => parts.join("");
var word = () => j("Qv", "7#", "mt", "R2", "x!");
var many = (unit, length) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
var DEFAULTS = [
  { id: "secret.key-shape", title: "Access keys and tokens recognised by their shape", kind: "token", class: "secret", example: () => j("gh", "p_", many("a1B2c3D4", 36)) },
  { id: "secret.private-key", title: "Private key blocks", kind: "private-key", class: "secret", example: () => j("-----BEGIN ", "PRIVATE KEY-----\n", many("Ab3dEf6hIj9kLm2n", 64), "\n-----END ", "PRIVATE KEY-----") },
  { id: "secret.key-material", title: "Long runs of key bytes without their frame lines", kind: "key-material", class: "secret", example: () => [1, 2, 3, 4].map((n3) => many(j("Ab3dEf6hIj", String(n3), "kLm2nPq8Rs"), 64)).join("\n") },
  { id: "secret.url-password", title: "A password inside a web or database address", kind: "password", class: "secret", example: () => j("postgres", "://", "svc:", word().replace("#", "-"), "@", "db.internal.test/app") },
  { id: "secret.auth-header", title: "Sign-in headers of a web request", kind: "token", class: "secret", example: () => j("Authori", "zation: ", "Bear", "er ", many("Zx9Qw8Er7T", 30)) },
  { id: "secret.labelled", title: "A password written after its label", kind: "password", class: "secret", example: () => j("Pass", "word: ", word()) },
  { id: "secret.listed", title: "Values listed under a passwords label", kind: "listed", class: "secret", example: () => j("Pass", "words:\nalice / ", word(), "\nbob / ", word(), "z\n\nThe rest of this page is about the line.\n\nSpare unit: ", word()) },
  { id: "secret.code", title: "Door, alarm and PIN codes", kind: "access-code", class: "secret", example: () => j("Door ", "code: ", "48", "15") },
  { id: "structure.column.secret", title: "A table column of passwords or safe combinations", kind: "combination", class: "secret", example: () => j("| Area | Combi", "nation |\n|---|---|\n| store | ", "12", "-34", "-56", " |") },
  { id: "structure.column.personal", title: "A table column of personal details (home phone, date of birth and the like)", kind: "phone", class: "personal", example: () => j("| Name | Home ", "phone |\n|---|---|\n| A. Example | ", "555", " 0142 ", "887", " |") },
  { id: "personal.us-ssn", title: "US social security numbers", kind: "ssn", class: "personal", example: () => j("SSN: ", "536", "-", "22", "-", "8714") },
  { id: "personal.card", title: "Payment card numbers", kind: "card", class: "personal", example: () => j("Card number: ", "4111", " 1111", " 1111", " 1111") },
  { id: "personal.iban", title: "Bank account numbers (IBAN)", kind: "iban", class: "personal", example: () => j("IBAN: ", "DE89", " 3704", " 0044", " 0532", " 0130", " 00") },
  { id: "personal.passport", title: "Passport numbers", kind: "passport", class: "personal", example: () => j("Passport number: ", "X", "48151", "623") },
  { id: "personal.national-id", title: "National identity and driving licence numbers", kind: "national-id", class: "personal", example: () => j("National ID number: ", "AB", "48151", "62C") },
  { id: "personal.email", title: "Personal e-mail addresses", kind: "email", class: "personal", example: () => j("Contact: ", "ana.example", "@", "mail.example.org") },
  { id: "personal.phone", title: "Private telephone numbers", kind: "phone", class: "personal", example: () => j("Mobile: ", "+1 ", "202", " 555 ", "0143") },
  { id: "personal.dob", title: "Dates of birth", kind: "date-of-birth", class: "personal", example: () => j("Date of birth: ", "1984", "-03-", "12") },
  { id: "personal.address", title: "Home addresses", kind: "home-address", class: "personal", example: () => j("Home address: ", "12 ", "Invented ", "Street, ", "Sampletown") },
  { id: "personal.ip", title: "Network (IP) addresses", kind: "ip-address", class: "personal", example: () => j("IP address: ", "10", ".20", ".30", ".40") }
];
var DEFAULT_RULE_IDS = DEFAULTS.map((d) => d.id);
var canDisableRule = (id) => DEFAULTS.some((d) => d.id === id && !isSureCredential(d.class, d.id));
function ruleIdOf(f) {
  if (f.label !== void 0) return `label:${f.label}`;
  return f.rule === "structure.column" ? `structure.column.${f.class === "secret" ? "secret" : "personal"}` : f.rule;
}
function ruleNamed(policy, id) {
  const d = DEFAULTS.find((x) => x.id === id);
  if (d) return { id, title: d.title, origin: "default" };
  const site = id.startsWith("site.") ? policy.siteRules?.find((r) => `site.${r.id}` === id) : void 0;
  return { id, title: site?.title ?? (id.startsWith("label:") ? `Declared in this site's policy: ${id.slice(6)}` : id), origin: "site" };
}
var fromTemplate = (t) => t.replace(/[9AX]/g, (c) => c === "A" ? "K" : "7");
function listRules(policy) {
  const off2 = new Set(policy.disabled ?? []);
  const out = DEFAULTS.map((d) => ({ id: d.id, title: d.title, kind: d.kind, class: d.class, origin: "default", on: !(off2.has(d.id) && canDisableRule(d.id)), canDisable: canDisableRule(d.id), example: d.example() }));
  for (const r of policy.siteRules ?? []) {
    const example = r.labels?.length ? `${r.labels[0]}: ${j("blue", "-", "42")}` : r.values?.length ? "" : fromTemplate(r.template ?? "");
    out.push({ id: `site.${r.id}`, title: r.title, kind: r.kind ?? "site", class: r.class ?? "secret", origin: "site", on: true, canDisable: false, example });
  }
  for (const l of policy.labels) {
    const words = l.match.words === void 0 ? [] : [l.match.words].flat();
    const columns2 = l.match.column === void 0 ? [] : [l.match.column].flat();
    const example = words.length ? words[0] : columns2.length ? `| Item | ${columns2[0]} |
|---|---|
| one | ${j("blue", "-", "42")} |` : "";
    out.push({ id: `label:${l.name}`, title: `Declared in this site's policy: ${l.name}`, kind: l.name, class: l.class, origin: "site", on: true, canDisable: false, example });
  }
  return out;
}

// src/redact/structure.ts
var SEPARATOR_ROW = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
var EMPTY_VALUE = /^(?:|-+|–|—|n\/?a|none|tbd|\.\.\.)$/i;
function fieldsOfLine(line2, sep) {
  const out = [];
  let i = 0;
  while (i <= line2.length) {
    let start = i;
    let end;
    while (line2[start] === " ") start++;
    if (line2[start] === '"') {
      let j2 = start + 1;
      while (j2 < line2.length && !(line2[j2] === '"' && line2[j2 + 1] !== '"')) j2 += line2[j2] === '"' ? 2 : 1;
      out.push({ text: line2.slice(start + 1, j2), start: start + 1, end: Math.min(j2, line2.length) });
      const next2 = line2.indexOf(sep, j2);
      if (next2 < 0) break;
      i = next2 + 1;
      continue;
    }
    const next = line2.indexOf(sep, start);
    end = next < 0 ? line2.length : next;
    const raw = line2.slice(start, end).trimEnd();
    out.push({ text: raw, start, end: start + raw.length });
    if (next < 0) break;
    i = next + 1;
  }
  return out;
}
function dataRow(line2, sep, columns2) {
  if (/[.!?]$/.test(line2.trimEnd())) return false;
  const fields = fieldsOfLine(line2, sep);
  return fields.length === columns2 && fields.every((f) => f.text.split(/\s+/).length <= 5) && fields.some((f) => /[\d@!#$%^&*+=]|[a-z][A-Z]/.test(f.text));
}
function delimitedHeader(line2) {
  if (line2.length > 400 || !/[,;\t]/.test(line2) || !/pass|pwd|secret|token|key|cred|pin|comb|code|phone|tel|mobile|contact|address|birth|dob|mail|ssn|social|national/i.test(line2) || /^[ \t]*[|#{[]|"[ \t]*:/.test(line2)) return void 0;
  for (const sep of [",", "	", ";"]) {
    const names = fieldsOfLine(line2.replace(/\r$/, ""), sep);
    if (names.length >= 2 && names.every((n3) => n3.text.split(/\s+/).length <= 4 && !/[\d:=.!?{}]/.test(n3.text)) && names.some((n3) => headerClass(normalizeHeader(n3.text)))) return { sep, columns: names.length };
  }
  return void 0;
}
function declaredCells(text2, wanted) {
  const lines = text2.split("\n");
  const offsets = [];
  let at = 0;
  for (const l of lines) {
    offsets.push(at);
    at += l.length + 1;
  }
  const out = [];
  const used = new Array(lines.length).fill(false);
  let blankFrom = -1;
  let blankTo = -1;
  const afterBlanks = (j2) => {
    if (j2 >= blankFrom && j2 < blankTo) return blankTo;
    let k = j2;
    while (k < lines.length && !lines[k].trim()) k++;
    blankFrom = j2;
    blankTo = k;
    return k;
  };
  for (let i = 1; i < lines.length; i++) {
    if (!SEPARATOR_ROW.test(lines[i]) || !lines[i].includes("-") || !lines[i - 1].includes("|")) continue;
    const headers = cellsOfLine(lines[i - 1]).map((c) => normalizeHeader(c.text));
    used[i - 1] = used[i] = true;
    const mine = headers.map((h) => h && wanted(h) ? h : null);
    let j2 = i + 1;
    for (; j2 < lines.length; j2++) {
      if (!lines[j2].trim()) {
        const k = afterBlanks(j2);
        if (lines[k]?.trim().startsWith("|") && cellsOfLine(lines[k]).length === headers.length && !SEPARATOR_ROW.test(lines[k + 1] ?? "")) {
          j2 = k - 1;
          continue;
        }
        break;
      }
      if (!lines[j2].includes("|")) break;
      used[j2] = true;
      cellsOfLine(lines[j2]).forEach((c, k) => {
        const h = mine[k];
        if (h && !EMPTY_VALUE.test(c.text)) out.push({ header: h, start: offsets[j2] + c.start, end: offsets[j2] + c.end });
      });
    }
    i = j2 - 1;
  }
  for (let i = 0; i < lines.length; i++) {
    if (used[i]) continue;
    const head = lines[i].replace(/\r$/, "");
    if (!head.trim() || head.trim().startsWith("|")) continue;
    for (const sep of [",", "	", ";"]) {
      const names = fieldsOfLine(head, sep);
      if (names.length < 2) continue;
      if (/"\s*:|^\s*[{[]/.test(head)) continue;
      if (names.some((n3) => n3.text.split(/\s+/).length > 5 || /[.!?]$/.test(n3.text) && !/\bno\.$/i.test(n3.text))) continue;
      if (names.some((n3) => /[:=](?!\s*$)|[{}]/.test(n3.text))) continue;
      const mine = names.map((n3) => {
        const h = normalizeHeader(n3.text);
        return h && wanted(h) ? h : null;
      });
      if (!mine.some(Boolean)) continue;
      let j2 = i + 1;
      for (; j2 < lines.length && !used[j2]; j2++) {
        const row2 = lines[j2].replace(/\r$/, "");
        if (!row2.trim()) {
          const k = afterBlanks(j2);
          if (k < lines.length && !used[k] && dataRow(lines[k].replace(/\r$/, ""), sep, names.length)) {
            j2 = k - 1;
            continue;
          }
          break;
        }
        const fields = fieldsOfLine(row2, sep);
        if (fields.length < 2 || Math.abs(fields.length - names.length) > 1) break;
        used[j2] = true;
        fields.forEach((f, k) => {
          const h = mine[k];
          if (h && !EMPTY_VALUE.test(f.text)) out.push({ header: h, start: offsets[j2] + f.start, end: offsets[j2] + f.end });
        });
      }
      used[i] = true;
      i = j2 - 1;
      break;
    }
  }
  return out;
}
function declaredRows(text2, wanted) {
  const lines = text2.split("\n");
  let at = 0;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line2 = lines[i];
    const lineAt2 = at;
    at += line2.length + 1;
    const t = line2.trim();
    if (!t.startsWith("|") || !t.endsWith("|")) continue;
    if (SEPARATOR_ROW.test(lines[i + 1] ?? "")) continue;
    const cells = cellsOfLine(line2);
    if (cells.length !== 2) continue;
    const h = normalizeHeader(cells[0].text);
    const v = cells[1];
    if (h && wanted(h) && !EMPTY_VALUE.test(v.text) && !wanted(normalizeHeader(v.text))) out.push({ header: h, start: lineAt2 + v.start, end: lineAt2 + v.end });
  }
  return out;
}

// src/redact/site.ts
var SITE_LIMITS = { rules: 200, words: 1e3, wordLength: 100, templates: 20, templateLength: 32 };
var CLASSES_ = ["secret", "personal", "sensitive"];
var KEYS = ["id", "title", "class", "kind", "labels", "values", "template", "by", "at"];
var RESERVED = ["listed", "contents_page", "access-code", "pin"];
var ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
var KIND = /^[a-z][a-z0-9 -]{0,30}$/;
var EDGE = /^[\p{L}\p{N}](?:.*[\p{L}\p{N}])?$/u;
var line = (v, most) => typeof v === "string" && v.length <= most && v.trim().length > 0 && !/[\r\n\u2028\u2029]/.test(v);
function siteRuleProblem(rule) {
  if (!rule || typeof rule !== "object" || Array.isArray(rule)) return "a rule must be an object";
  const r = rule;
  if (Object.keys(r).some((k) => !KEYS.includes(k))) return `a rule has a field that is not part of the schema (allowed: ${KEYS.join(", ")})`;
  if (typeof r["id"] !== "string" || !ID.test(r["id"])) return 'id must be 1 to 64 of a-z, 0-9, ".", "_", "-", beginning with a letter or digit';
  if (!line(r["title"], 120)) return "title must be one line of 1 to 120 characters";
  if (r["class"] !== void 0 && !CLASSES_.includes(r["class"])) return `class must be one of ${CLASSES_.join(", ")}`;
  const kind = r["kind"];
  if (kind !== void 0 && (typeof kind !== "string" || !KIND.test(kind) || RESERVED.includes(kind) || kind in {})) return `kind must be 1 to 31 of a-z, 0-9, space or "-", and none of ${RESERVED.join(", ")}`;
  if (!line(r["by"], 500)) return "by is required (who added the rule)";
  if (!line(r["at"], 500)) return "at is required (when the rule was added)";
  const given = ["labels", "values", "template"].filter((k) => r[k] !== void 0);
  if (given.length !== 1) return "a rule needs exactly one of labels, values, template";
  if (given[0] === "template") {
    const t = r["template"];
    if (!line(t, SITE_LIMITS.templateLength) || t.length < 3 || t !== t.trim() || !/[9AX]/.test(t)) return `template must be one line of 3 to ${SITE_LIMITS.templateLength} characters with at least one of 9 (a digit), A (a letter), X (either), no space at its ends`;
    return void 0;
  }
  const list3 = r[given[0]];
  const labels = given[0] === "labels";
  if (!Array.isArray(list3) || !list3.length) return `${given[0]} must be a list with at least one entry`;
  if (list3.length > SITE_LIMITS.words) return `${given[0]} has more than ${SITE_LIMITS.words} entries`;
  for (const w of list3) {
    if (!line(w, SITE_LIMITS.wordLength) || w !== w.trim()) return `every entry of ${given[0]} must be one line of at most ${SITE_LIMITS.wordLength} characters with no space at its ends`;
    if (labels ? !(w.length >= 2 && EDGE.test(w)) : !(w.length >= 3 && /[\p{L}\p{N}]/u.test(w))) return labels ? "a label word has at least 2 characters and begins and ends with a letter or digit" : "a value has at least 3 characters and holds a letter or digit";
  }
  return void 0;
}
function siteRulesProblems(list3) {
  if (!Array.isArray(list3)) return ["site_rules must be a list"];
  if (list3.length > SITE_LIMITS.rules) return [`site_rules has more than ${SITE_LIMITS.rules} rules`];
  const out = [];
  const ids = /* @__PURE__ */ new Set();
  let words = 0;
  let templates = 0;
  for (const [i, r] of list3.entries()) {
    const problem = siteRuleProblem(r);
    if (problem) {
      out.push(`site_rules[${i}]: ${problem}`);
      if (out.length >= 3) break;
      continue;
    }
    const rule = r;
    if (ids.has(rule.id)) out.push(`site_rules[${i}].id is used twice`);
    ids.add(rule.id);
    words += (rule.labels?.length ?? 0) + (rule.values?.length ?? 0);
    if (rule.template !== void 0) templates++;
    if (words > SITE_LIMITS.words) break;
  }
  if (words > SITE_LIMITS.words) out.push(`site_rules holds more than ${SITE_LIMITS.words} label words and values together`);
  if (templates > SITE_LIMITS.templates) out.push(`site_rules holds more than ${SITE_LIMITS.templates} templates`);
  return out;
}
var fold = (t) => t.replace(/[\t\u00a0]/g, " ").replace(/[\p{Lu}\p{Lt}]/gu, (c) => {
  const l = c.toLowerCase();
  return l.length === c.length ? l : c;
});
function automaton(words) {
  const root = { next: /* @__PURE__ */ new Map() };
  for (const { word: word2, rule } of words) {
    let at = root;
    for (let i = 0; i < word2.length; i++) {
      const c = word2.charCodeAt(i);
      let n3 = at.next.get(c);
      if (!n3) at.next.set(c, n3 = { next: /* @__PURE__ */ new Map() });
      at = n3;
    }
    at.end ??= { length: word2.length, rule };
  }
  const queue = [];
  for (const n3 of root.next.values()) {
    n3.fail = root;
    queue.push(n3);
  }
  for (let q = 0; q < queue.length; q++) {
    const at = queue[q];
    for (const [c, n3] of at.next) {
      let f = at.fail;
      while (f !== root && !f.next.has(c)) f = f.fail;
      n3.fail = f.next.get(c) ?? root;
      const short2 = n3.fail.end ? n3.fail : n3.fail.shorter;
      if (short2) n3.shorter = short2;
      queue.push(n3);
    }
  }
  return root;
}
function walk(root, text2, found) {
  let at = root;
  for (let i = 0; i < text2.length; i++) {
    const c = text2.charCodeAt(i);
    while (at !== root && !at.next.has(c)) at = at.fail;
    at = at.next.get(c) ?? root;
    const hit = at.end ? at : at.shorter;
    if (hit) found(hit, i + 1);
  }
}
var compiled = /* @__PURE__ */ new WeakMap();
function compile(rules) {
  let c = compiled.get(rules);
  if (c) return c;
  const labels = [];
  const values = [];
  const headers = /* @__PURE__ */ new Map();
  const templates = [];
  rules.forEach((r, i) => {
    for (const w of r.labels ?? []) {
      labels.push({ word: fold(w), rule: i });
      const h = normalizeHeader(w);
      if (!headers.has(h)) headers.set(h, i);
    }
    for (const w of r.values ?? []) values.push({ word: fold(w), rule: i });
    if (r.template !== void 0) templates.push({ t: r.template, rule: i });
  });
  c = { ...labels.length ? { labels: automaton(labels) } : {}, ...values.length ? { values: automaton(values) } : {}, headers, templates };
  compiled.set(rules, c);
  return c;
}
var DIGIT = 1;
var LETTER = 2;
var PLACEHOLDER = /\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):[^\]\n]{0,120}\]/g;
var CLOSING = " 	\xA0*_`\"'\u201D\u2019)]";
function siteSpans(text2, rules, column) {
  if (!text2 || !rules.length) return [];
  const c = compile(rules);
  const out = [];
  const span = (i, start, end) => ({ class: rules[i].class ?? "secret", kind: rules[i].kind ?? "site", rule: `site.${rules[i].id}`, start, end });
  if (column !== void 0) {
    const i = c.headers.get(normalizeHeader(column));
    if (i !== void 0) out.push(span(i, 0, text2.length));
  }
  const folded = c.labels || c.values || c.templates.length ? fold(text2) : "";
  if (c.labels) {
    let done = 0;
    let lineStart = 0;
    let lineEnd = -1;
    let row2 = false;
    walk(c.labels, folded, (node, to) => {
      if (to <= done) return;
      let hit = node;
      while (hit) {
        const from = to - hit.end.length;
        if (from === 0 || !/[\p{L}\p{N}]/u.test(text2[from - 1])) break;
        hit = hit.shorter;
      }
      if (!hit) return;
      let j2 = to;
      while (j2 < text2.length && CLOSING.includes(text2[j2])) j2++;
      if (text2[j2] !== ":" && text2[j2] !== "=" && text2[j2] !== "\uFF1A") return;
      j2++;
      let marks = j2;
      while (marks < text2.length && "*_`".includes(text2[marks])) marks++;
      if (marks === text2.length || /\s/.test(text2[marks])) j2 = marks;
      while (j2 < text2.length && text2[j2] !== "\n" && /\s/.test(text2[j2])) j2++;
      if (to > lineEnd) {
        lineStart = text2.lastIndexOf("\n", to - 1) + 1;
        lineEnd = text2.indexOf("\n", to);
        if (lineEnd < 0) lineEnd = text2.length;
        let head = lineStart;
        while (head < lineEnd && (text2[head] === " " || text2[head] === "	")) head++;
        row2 = text2[head] === "|";
      }
      let stop = lineEnd;
      if (row2) {
        for (let k = j2; k < lineEnd; k++) if (text2[k] === "|") {
          stop = k;
          break;
        }
      }
      let end = stop;
      while (end > j2 && /\s/.test(text2[end - 1])) end--;
      if (end > j2) {
        out.push(span(hit.end.rule, j2, end));
        done = end;
      }
    });
  }
  if (c.values) {
    const taken = [];
    walk(c.values, folded, (node, to) => {
      const s = span(node.end.rule, to - node.end.length, to);
      for (let last = taken[taken.length - 1]; last && last.end >= s.start && last.class === s.class && last.kind === s.kind; last = taken[taken.length - 1]) {
        s.start = Math.min(s.start, last.start);
        s.rule = last.rule;
        taken.pop();
      }
      taken.push(s);
    });
    for (const s of taken) out.push(s);
  }
  if (c.templates.length) {
    const kind = new Uint8Array(text2.length + 1);
    for (const re of [[new RegExp("\\p{Nd}", "gu"), DIGIT], [new RegExp("\\p{L}", "gu"), LETTER]]) for (const m of text2.matchAll(re[0])) kind.fill(re[1], m.index, m.index + m[0].length);
    const all = c.templates.map(({ t, rule }) => ({ t, low: fold(t), rule }));
    const rank = (s) => s.class === "secret" ? 3 : s.class === "personal" ? 2 : 1;
    let last;
    for (let s = 0; s < text2.length; s++) {
      if (s > 0 && kind[s - 1]) continue;
      for (const { t, low, rule } of all) {
        if (s + t.length > text2.length) continue;
        let i = 0;
        for (; i < t.length; i++) {
          const want = t[i];
          const have = kind[s + i];
          if (want === "9" ? have !== DIGIT : want === "A" ? have !== LETTER : want === "X" ? !have : folded[s + i] !== low[i]) break;
        }
        if (i !== t.length || kind[s + t.length]) continue;
        const found = span(rule, s, s + t.length);
        if (!last || s >= last.end) out.push(last = found);
        else {
          const end = Math.max(last.end, found.end);
          if (rank(found) > rank(last)) Object.assign(last, found, { start: last.start });
          last.end = end;
        }
      }
    }
  }
  if (out.length && text2.includes("[")) {
    const marks = [...text2.matchAll(PLACEHOLDER)].map((m) => [m.index, m.index + m[0].length]);
    const starts = marks.map((m) => m[0]);
    if (marks.length) return out.filter((s) => {
      const m = marks[after(starts, s.start) - 1];
      return !(m && s.end <= m[1]);
    });
  }
  return out;
}

// src/redact/policy.ts
var POLICY_SCHEMA = "nexus.redaction-policy/1";
var CLASSES = ["secret", "personal", "sensitive"];
var POINTS = ["ingest", "index", "hosted", "local", "person", "published", "log", "agent", "terminal", "fixture"];
var STRICTNESS = { allow: 0, tokenise: 1, mask: 2, block: 3, refuse: 4 };
var stricter = (a, b) => STRICTNESS[b] > STRICTNESS[a] ? b : a;
var row = (secret, personal3, sensitive) => ({ secret, personal: personal3, sensitive });
var DEFAULT_ACTIONS = {
  ingest: row("allow", "allow", "allow"),
  index: row("mask", "allow", "allow"),
  hosted: row("mask", "mask", "block"),
  local: row("mask", "allow", "allow"),
  person: row("mask", "mask", "mask"),
  published: row("mask", "mask", "allow"),
  log: row("mask", "mask", "mask"),
  agent: row("mask", "mask", "block"),
  terminal: row("mask", "allow", "allow"),
  fixture: row("refuse", "refuse", "refuse")
};
function defaultPolicy() {
  return { revision: null, rules: RULES_VERSION, actions: {}, projectActions: {}, localModels: [], labels: [], exceptions: [], roles: {}, allow: {}, pictures: {}, warnings: [] };
}
function invalidPolicy(reason) {
  return { ...defaultPolicy(), invalid: reason };
}
var isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var isText = (v) => typeof v === "string" && v.trim().length > 0 && v.length <= 500;
var isTexts = (v) => Array.isArray(v) && v.every(isText);
var ACTIONS = Object.keys(STRICTNESS);
var HOST_PORT = /^(?:\[[0-9a-fA-F:.]+\]|[A-Za-z0-9][A-Za-z0-9._-]*):\d{1,5}$/;
var DAY = /^\d{4}-\d{2}-\d{2}/;
var usesExtensions = (doc2) => isObject(doc2) && Object.keys(doc2).some((k) => /^(?:site|disabled)/i.test(k));
function policyProblems(doc2) {
  const out = [];
  if (!isObject(doc2)) return ["the file is not a JSON object"];
  const only = (o, keys, at) => {
    if (Object.keys(o).some((k) => !keys.includes(k))) out.push(`${at} has a field that is not part of the schema (allowed: ${keys.join(", ")})`);
  };
  only(doc2, ["$schema", "schema", "revision", "rules", "actions", "hostedProviders", "localModels", "labels", "exceptions", "roles", "allow", "pictures", ...usesExtensions(doc2) ? ["site_rules", "disabled_defaults"] : []], "the file");
  if (doc2["site_rules"] !== void 0) out.push(...siteRulesProblems(doc2["site_rules"]));
  const disabled = doc2["disabled_defaults"];
  if (disabled !== void 0) {
    if (!Array.isArray(disabled) || disabled.length > 100) out.push("disabled_defaults must be a list of at most 100 entries");
    else disabled.forEach((d, i) => {
      if (!isObject(d)) {
        out.push(`disabled_defaults[${i}] must be an object`);
        return;
      }
      only(d, ["rule", "by", "at"], `disabled_defaults[${i}]`);
      if (!DEFAULT_RULE_IDS.includes(d["rule"])) out.push(`disabled_defaults[${i}].rule must be the id of a built-in rule`);
      else if (!canDisableRule(d["rule"])) out.push(`disabled_defaults[${i}].rule names a rule that cannot be switched off (it finds sure passwords and keys)`);
      for (const k of ["by", "at"]) if (!isText(d[k])) out.push(`disabled_defaults[${i}].${k} is required`);
    });
  }
  if (doc2["schema"] !== POLICY_SCHEMA) out.push(`schema must be "${POLICY_SCHEMA}"`);
  if (!Number.isInteger(doc2["revision"]) || doc2["revision"] < 0) out.push("revision must be a whole number");
  if (doc2["rules"] !== void 0 && doc2["rules"] !== RULES_VERSION) out.push(`rules must be "${RULES_VERSION}" (this version knows no other rule set)`);
  const actions = doc2["actions"];
  if (actions !== void 0) {
    if (!isObject(actions)) out.push("actions must be an object: point, then class, then action");
    else for (const [point, byClass] of Object.entries(actions)) {
      if (!POINTS.includes(point) || !isObject(byClass)) {
        out.push(`actions has a point that is not one of ${POINTS.join(", ")}`);
        continue;
      }
      for (const [cls, a] of Object.entries(byClass)) if (!CLASSES.includes(cls) || !ACTIONS.includes(a)) out.push(`actions.${point} must map a class (${CLASSES.join(", ")}) to an action (${ACTIONS.join(", ")})`);
    }
  }
  if (doc2["hostedProviders"] !== void 0 && !isTexts(doc2["hostedProviders"])) out.push("hostedProviders must be a list of names");
  if (doc2["localModels"] !== void 0 && (!isTexts(doc2["localModels"]) || !doc2["localModels"].every((x) => HOST_PORT.test(x)))) out.push("localModels must be a list of host:port");
  const labels = doc2["labels"];
  if (labels !== void 0) {
    if (!Array.isArray(labels)) out.push("labels must be a list");
    else labels.forEach((l, i) => {
      if (!isObject(l)) {
        out.push(`labels[${i}] must be an object`);
        return;
      }
      only(l, ["name", "class", "match", "action"], `labels[${i}]`);
      if (!isText(l["name"]) || /[\[\]\n]/.test(l["name"])) out.push(`labels[${i}].name must be a short text without brackets`);
      if (!CLASSES.includes(l["class"])) out.push(`labels[${i}].class must be one of ${CLASSES.join(", ")}`);
      if (l["action"] !== void 0 && !ACTIONS.includes(l["action"])) out.push(`labels[${i}].action must be one of ${ACTIONS.join(", ")}`);
      const m = l["match"];
      if (!isObject(m) || !Object.keys(m).length) {
        out.push(`labels[${i}].match must name at least one thing to match`);
        return;
      }
      only(m, ["library", "folder", "heading", "department", "documentClass", "column", "words", "tableColumn"], `labels[${i}].match`);
      for (const v of Object.values(m)) if (!(isText(v) || isTexts(v) && v.length > 0)) {
        out.push(`labels[${i}].match values must be a text or a list of texts`);
        break;
      }
    });
  }
  const exceptions = doc2["exceptions"];
  if (exceptions !== void 0) {
    if (!Array.isArray(exceptions)) out.push("exceptions must be a list");
    else exceptions.forEach((e, i) => {
      if (!isObject(e)) {
        out.push(`exceptions[${i}] must be an object`);
        return;
      }
      only(e, ["label", "class", "library", "department", "point", "action", "by", "at", "reason", "expiry"], `exceptions[${i}]`);
      for (const k of ["by", "at", "reason"]) if (!isText(e[k])) out.push(`exceptions[${i}].${k} is required`);
      for (const k of ["label", "library", "department"]) if (e[k] !== void 0 && !isText(e[k])) out.push(`exceptions[${i}].${k} must be a text`);
      if (e["class"] !== void 0 && !CLASSES.includes(e["class"])) out.push(`exceptions[${i}].class must be one of ${CLASSES.join(", ")}`);
      if (e["label"] === void 0 && e["class"] === void 0) out.push(`exceptions[${i}] needs a label or a class`);
      if (!POINTS.includes(e["point"])) out.push(`exceptions[${i}].point must be one of ${POINTS.join(", ")}`);
      if (!ACTIONS.includes(e["action"])) out.push(`exceptions[${i}].action must be one of ${ACTIONS.join(", ")}`);
      if (e["expiry"] !== void 0 && (!isText(e["expiry"]) || !DAY.test(e["expiry"]) || Number.isNaN(Date.parse(e["expiry"])))) out.push(`exceptions[${i}].expiry must be a date, YYYY-MM-DD`);
    });
  }
  const roles = doc2["roles"];
  if (roles !== void 0 && (!isObject(roles) || !Object.values(roles).every(isTexts))) out.push("roles must map a role to a list of classes or label names");
  const allow = doc2["allow"];
  if (allow !== void 0) {
    if (!isObject(allow)) out.push("allow must be an object");
    else {
      only(allow, ["mailDomains", "roleMailboxes", "departmentNumbers", "phrases"], "allow");
      for (const v of Object.values(allow)) if (!isTexts(v)) {
        out.push("allow values must be lists of texts");
        break;
      }
    }
  }
  const pictures = doc2["pictures"];
  if (pictures !== void 0) {
    if (!isObject(pictures)) out.push("pictures must be an object");
    else {
      only(pictures, ["libraries", "documents"], "pictures");
      for (const v of Object.values(pictures)) if (!isTexts(v)) {
        out.push("pictures values must be lists of texts");
        break;
      }
    }
  }
  return [...new Set(out)];
}
function buildPolicy(user, project) {
  const p = defaultPolicy();
  const warnings = p.warnings;
  if (user) {
    p.revision = user.revision;
    if (user.actions) p.actions = user.actions;
    if (user.hostedProviders) p.hostedProviders = [...user.hostedProviders];
    p.localModels = [...user.localModels ?? []];
    p.labels = [...user.labels ?? []];
    p.exceptions = [...user.exceptions ?? []];
    p.roles = user.roles ?? {};
    p.allow = user.allow ?? {};
    p.pictures = user.pictures ?? {};
    if (user.site_rules?.length) p.siteRules = [...user.site_rules];
    if (user.disabled_defaults?.length) p.disabled = [...new Set(user.disabled_defaults.map((d) => d.rule))];
    for (const [point, byClass] of Object.entries(p.actions)) {
      const a = byClass?.secret;
      if (a !== void 0 && STRICTNESS[a] < STRICTNESS[DEFAULT_ACTIONS[point].secret]) warnings.push(`actions.${point}.secret is not applied: a secret can only be treated more strictly`);
    }
    if (p.exceptions.some((e) => e.class === "secret")) warnings.push("an exception for the class secret is not applied: no exception can send a secret anywhere");
  }
  if (project) {
    p.projectRevision = project.revision;
    p.projectActions = project.actions ?? {};
    if (project.hostedProviders) p.hostedProviders = p.hostedProviders ? p.hostedProviders.filter((x) => project.hostedProviders.includes(x)) : [...project.hostedProviders];
    p.labels = [...p.labels, ...(project.labels ?? []).map((l) => ({ ...l, fromProject: true }))];
    if (project.site_rules?.length) p.siteRules = [...p.siteRules ?? [], ...project.site_rules];
    for (const k of ["localModels", "exceptions", "roles", "allow", "pictures", "disabled_defaults"]) {
      const v = project[k];
      if (v !== void 0 && (Array.isArray(v) ? v.length : Object.keys(v).length)) warnings.push(`the project file's ${k} is not applied: a project file may only tighten`);
    }
  }
  return p;
}
function hostPort(url) {
  try {
    const u = new URL(url);
    return { host: u.hostname.toLowerCase().replace(/^\[|\]$/g, ""), port: u.port || (u.protocol === "https:" ? "443" : "80") };
  } catch {
    return null;
  }
}
function isLocalDestination(policy, destination) {
  if (!destination) return false;
  if (destination.inProcess === true) return true;
  const d = destination.url ? hostPort(destination.url) : null;
  if (!d) return false;
  return policy.localModels.some((entry2) => {
    const i = entry2.lastIndexOf(":");
    return i > 0 && entry2.slice(0, i).toLowerCase().replace(/^\[|\]$/g, "") === d.host && entry2.slice(i + 1) === d.port;
  });
}
var PROVIDER_HOSTS = {
  anthropic: (h) => h === "api.anthropic.com",
  openai: (h) => h === "api.openai.com",
  google: (h) => h === "generativelanguage.googleapis.com" || h === "aiplatform.googleapis.com" || h.endsWith("-aiplatform.googleapis.com")
};
function hostedAllowed(policy, destination) {
  if (!policy.hostedProviders) return true;
  const d = destination?.url ? hostPort(destination.url) : null;
  if (!d) return false;
  return policy.hostedProviders.some((p) => {
    const known = PROVIDER_HOSTS[p.toLowerCase()];
    return known ? known(d.host) : p.toLowerCase() === d.host;
  });
}
var same = (a, b) => a !== void 0 && b !== void 0 && a.toLowerCase() === b.toLowerCase();
function actionFor(policy, point, finding, context = {}, role, now = Date.now()) {
  const cls = finding.class;
  if (finding.rule === "library.sensitive") return point === "hosted" || point === "agent" ? "block" : point === "log" ? "mask" : point === "fixture" ? "refuse" : "allow";
  const base = isCodeTier(finding.rule) && point === "terminal" ? "allow" : DEFAULT_ACTIONS[point][cls];
  const set = policy.actions[point]?.[cls];
  let action = set === void 0 ? base : cls === "secret" ? stricter(base, set) : set;
  const label = finding.label === void 0 ? void 0 : policy.labels.find((l) => l.name === finding.label && l.class === cls && !!l.fromProject === !!finding.fromProject);
  if (label?.action) action = stricter(action, label.action);
  if (isCodeTier(finding.rule) && point === "person" && role !== void 0 && policy.roles[role]?.includes(finding.rule)) action = "allow";
  if (cls !== "secret") {
    const seen = role === void 0 ? void 0 : policy.roles[role];
    if (seen && point === "person" && (seen.includes(cls) || finding.label !== void 0 && seen.includes(finding.label))) action = "allow";
    if (!finding.fromProject) for (const e of policy.exceptions) {
      if (e.point !== point || e.class === "secret") continue;
      if (e.label !== void 0 && e.label !== finding.label) continue;
      if (e.class !== void 0 && e.class !== cls) continue;
      if (e.library !== void 0 && !same(e.library, context.library)) continue;
      if (e.department !== void 0 && !same(e.department, context.department)) continue;
      if (e.expiry !== void 0 && Date.parse(e.expiry) + 864e5 <= now) continue;
      action = e.action;
    }
  }
  const floor = policy.projectActions[point]?.[cls];
  return floor === void 0 ? action : stricter(action, floor);
}

// src/redact/lists.ts
var ENTITY = /&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,30});/gi;
var INTRODUCES = /^(?:(?:these|they|it|which) (?:is|are) )?(?:as follows|as below|see below|listed below|shown below|below|the following|following|as shown(?: below)?)$/i;
var HERE = /^(?:here (?:they|it) (?:are|is)|here (?:are|is)(?: they| them)?|these are(?: they| them)?)$/i;
var PICTURE = /^!\[[^\]\n]{0,200}\]\([^)\n]{0,400}\)$/;
var WORDS_IN_BRACKETS = new RegExp("^\\(\\p{L}+(?:(?:['\u2019-]|[,.;:]? )\\p{L}+){0,11}[,.;:]?\\)$", "u");
function fillers(lines) {
  let commented;
  const inComment = () => {
    const out = /* @__PURE__ */ new Set();
    let open = false;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const rest = open ? l.includes("-->") ? l.slice(l.indexOf("-->") + 3) : "" : l;
      if (open && !rest.trim()) out.add(i);
      if (open && l.includes("-->")) open = false;
      if (rest.lastIndexOf("<!--") > rest.lastIndexOf("-->")) open = true;
    }
    return out;
  };
  return (n3) => {
    const line2 = lines[n3].replace(/\r$/, "");
    if (line2.length > 2e3) return false;
    if (/^[ \t>]*(?:```|~~~)/.test(line2) || (commented ??= inComment()).has(n3)) return true;
    const t = line2.replace(/<!--.*?(?:-->|$)/g, " ").replace(/<\/?[A-Za-z][^<>]{0,200}>/g, " ").replace(ENTITY, " ").replace(/[*_`]/g, "").trim();
    if (!/[\p{L}\p{N}]/u.test(t) || t.endsWith(":") || /^(?:[-+>] ?)?(?:\d{1,3}|[A-Za-z])[.)]$/.test(t)) return true;
    if (/^(?:[-+>] ?)?\(\d{1,3}\)$/.test(t) || PICTURE.test(line2.trim()) || WORDS_IN_BRACKETS.test(t)) return true;
    const said = t.replace(/^[-+>(] ?|[\s.…:)-]+$/g, "");
    if (INTRODUCES.test(said) || HERE.test(said)) return true;
    return t.startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(lines[n3 + 1] ?? "");
  };
}
var OPENER_FORMS = [
  ...[
    "passwords",
    "pass words",
    "passcodes",
    "pass codes",
    "passphrases",
    "pass phrases",
    "logins",
    "log-ins",
    "password details",
    "password data",
    "password list",
    "password table",
    "password sheet",
    "password register",
    "passcode details",
    "passcode data",
    "passcode list",
    "passcode table",
    "passcode sheet",
    "passcode register",
    "login details",
    "login data",
    "login list",
    "login table",
    "login sheet",
    "login register",
    "log-in details",
    "log-in data",
    "log-in list",
    "log-in table",
    "log-in sheet",
    "log-in register",
    "login credentials",
    "log-in credentials",
    "admin credentials",
    "user credentials",
    "access credentials",
    "system credentials"
  ].map((form) => ({ form, line: true })),
  ...["password", "pass word", "passcode", "pass code", "passphrase", "pass phrase", "passwort", "kennwort"].map((form) => ({ form, line: false }))
];
var patternOf = (forms) => `(?:${[...forms].sort((a, b) => b.form.length - a.form.length).map((f) => f.form.replace(/ /g, "[ _-]")).join("|")})`;
var MANY = patternOf(OPENER_FORMS.filter((f) => f.line));
var ENDS_IN_MANY = new RegExp(String.raw`(?<![\p{L}])${MANY}$`, "iu");
var HOLDS_MANY = new RegExp(String.raw`(?<![\p{L}])${MANY}(?![\p{L}])`, "iu");
var VERB = /(?<![\p{L}])(?:[Ii]s|[Aa]re|[Ww]as|[Ww]ere|[Hh]as|[Hh]ave|[Hh]ad|[Dd]oes|[Dd]id|[Cc]ould|[Ww]ould|[Ss]hall|[Ss]hould|[Mm]ust|[Ff]ollow|can|may|will|might)(?![\p{L}'’])/u;
var POINTS_DOWN = /(?<![\p{L}])(?:as follows|as below|(?:listed|shown|given) below|the following)(?![\p{L}])/giu;
var hasVerb = (text2) => VERB.test(text2.replace(POINTS_DOWN, " "));
var LEADS_IN = /(?<![\p{L}])(?:are|(?:are|is) (?:as follows|as below|listed below|shown below|given below|the following))[.…]?[ \t]*[*_"'”’)\]]*$/iu;
var AS_FOLLOWS = /[ \t]+(?:as follows|as below|listed below|shown below|given below|below)[ \t]*$/i;
function listOpener(line2) {
  if (line2.length > 300 || !HOLDS_MANY.test(line2)) return void 0;
  const t = line2.trim().replace(/^(?:(?:[-*+]|>|\d{1,3}(?:\.\d{1,3}){0,4}[.)]?)[ \t]+|>[ \t]*|#{1,6}[ \t]+)+/, "").replace(/[ \t#]+$/, "").replace(/[*_`]/g, "").trim();
  if (!t || t.startsWith("|") || /[:=]$/.test(t)) return void 0;
  if (LEADS_IN.test(t)) return { sentence: true };
  const core = t.replace(/\([^()]{0,80}\)/g, " ").trim().replace(AS_FOLLOWS, "").replace(/[ \t]+\d{1,4}$/, "").trim();
  if (core.split(/\s+/).length > 6 || !ENDS_IN_MANY.test(core) || /[.!?][ \t]*$/.test(t)) return void 0;
  return { sentence: hasVerb(core) };
}
var ITEM = /^([ \t]{0,40})(?:[-*+]|\d{1,3}[.)])[ \t]/;
var MARK = /^[ \t]{0,12}(?:(?:(?:[-*+]|\d{1,3}[.)])[ \t]{1,4}|>[ \t]{0,4}))?/;
var NAME_MARK2 = /->|=>|→|:(?!\/\/)|=|\||(?<=[ \t])(?:[-–—]|\/)(?=[ \t])/;
var ABOUT_THE_DOCUMENT = /^(?:version|revision|rev\.?|date|page|owner|author|status|chapter|section|updated|last updated|document|doc|title|issue|note|see|step \d+|problem|symptom|cause|remedy|solution)$/i;
var NOT_A_VALUE = /^(?:\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):.*|\$\{[^}]*\}|\$\([^)]*\)|\$[A-Z_]{2,}|<[A-Za-z_ -]*>|\{\{.*\}\}|.*:\/\/.*|[.~]?(?:\/[\w.-]+){2,}\/?|[A-Z]+(?:_[A-Z]+)+|v?\d+(?:\.\d+)+|\d{1,4}([./-])\d{1,2}\1\d{1,4}|\d{1,2}:\d{2}(?::\d{2})?|(?:19|20)\d\d|\d{1,2}|.*\.(?:txt|md|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|png|jpe?g|html?))$/i;
var bare = (v) => v.replace(/^(?:\*\*|__|[`"'“‘(\[])+/, "").replace(/(?:\*\*|__|[`"'”’.,;:)\]])+$/, "");
function looksLikeAValue(token) {
  if (token.length > 200) return false;
  const v = bare(token);
  if (v.length < 3 || NOT_A_VALUE.test(v)) return false;
  return /\d|[!@#$%^&*+=?~{}\\£€§]/.test(v) || /.[A-Z]/.test(v) && /[a-z]/.test(v);
}
var CONNECTS = /^(?:\/|\||&|,|;|-|–|—|->|=>|→|or|and)$/i;
var trimBlanksAtEnd = (text2) => {
  let b = text2.length;
  while (b > 0 && (text2[b - 1] === " " || text2[b - 1] === "	" || text2[b - 1] === "\r")) b--;
  return text2.slice(0, b);
};
function namedEntry(line2, from) {
  const body = trimBlanksAtEnd(line2.slice(from));
  if (body.length > 300) return void 0;
  const open = body.replace(/\([^()]{0,200}\)/g, (m2) => " ".repeat(m2.length));
  const m = NAME_MARK2.exec(open);
  if (!m) return void 0;
  const name2 = open.slice(0, m.index).replace(/[*_`]/g, "").trim();
  if (!name2 || name2.split(/\s+/).length > 6 || ABOUT_THE_DOCUMENT.test(name2)) return void 0;
  const after5 = m.index + m[0].length;
  const tokens = open.slice(after5).split(/\s+/).map(bare).filter((x) => x && !CONNECTS.test(x));
  if (!tokens.length || tokens.length > 3) return void 0;
  const strong = tokens.some(looksLikeAValue);
  if (!strong && (tokens.length > 1 ? !/(?:^|\s)\/(?:\s|$)/.test(open.slice(after5)) : new RegExp("^\\p{L}+$", "u").test(tokens[0]) && /[.!?]$/.test(open.trimEnd()))) return void 0;
  let a = from + after5;
  let b = from + body.length;
  while (a < b && /[ \t*_]/.test(line2[a])) a++;
  while (b > a && /[*_]/.test(line2[b - 1])) b--;
  return b > a ? { form: "named", spans: [[a, b]], strong, weak: false } : void 0;
}
function tokenEntry(line2, from) {
  const body = line2.slice(from).trim();
  if (/\s/.test(body) || body.length > 200) return void 0;
  const v = bare(body);
  if (v.length < 3 || !/[\p{L}\p{N}]/u.test(v) || HOLDS_MANY.test(v)) return void 0;
  const a = line2.indexOf(v, from);
  const strong = looksLikeAValue(v);
  return { form: "token", spans: [[a, a + v.length]], strong, weak: !strong };
}
function rowEntry(line2, ruled) {
  const cells = cellsOfLine(line2.replace(/\r$/, ""));
  if (!cells.length) return void 0;
  const spans = [];
  let strong = false;
  for (const c of cells.length === 1 ? cells : cells.slice(1)) {
    if (c.text.length > 300) continue;
    const tokens = c.text.split(/\s+/).map(bare).filter((x) => x && !CONNECTS.test(x));
    if (!tokens.length || tokens.length > 3) continue;
    const s = tokens.some(looksLikeAValue);
    strong ||= s;
    if (s || !ruled && tokens.length === 1 && !NOT_A_VALUE.test(tokens[0])) spans.push([c.start, c.end]);
  }
  return { form: "row", spans, strong, weak: false };
}
var RULE_ROW = /^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t\r]*$/;
var HEADING = /^[ \t]{0,3}#{1,6}[ \t]/;
var MARKUP_ONLY = /&(?:#\d{1,7}|#x[0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,30});|!\[[^\]\n]{0,200}\]\([^)\n]{0,400}\)|<\/?(?:br|p|div|span|b|i|u|em|strong|hr|wbr)(?![A-Za-z0-9])[^<>]{0,200}>|<!--[^\n]{0,2000}?-->/g;
var FENCE2 = /^[ \t]{0,3}(?:`{3}|~{3})/;
function valueOf(line2, row2, push) {
  if (row2) {
    const cells = cellsOfLine(line2);
    for (const c of cells.length === 1 ? cells : cells.slice(1)) if (HOLDS.test(c.text)) push(c.start, c.end);
    return;
  }
  let a = MARK.exec(line2)[0].length;
  let b = line2.length;
  const open = line2.length > 2e3 ? line2 : line2.replace(/\([^()]{0,200}\)/g, (m2) => " ".repeat(m2.length));
  const m = NAME_MARK2.exec(open.slice(a));
  if (m) a += m.index + m[0].length;
  while (a < b && " 	*_".includes(line2[a])) a++;
  while (b > a && " 	\r*_".includes(line2[b - 1])) b--;
  if (b > a && HOLDS.test(line2.slice(a, b))) push(a, b);
}
var HOLDS = /[\p{L}\p{N}!@#$%^&+?~]/u;
var asEntry = (line2) => {
  if (line2.length > 300) return line2;
  const m = NAME_MARK2.exec(line2);
  if (!m) return line2;
  const name2 = line2.slice(MARK.exec(line2)[0].length, m.index).replace(/[*_`]/g, "").trim();
  const value = line2.slice(m.index + m[0].length).trim();
  return !name2 || !value || /\s/.test(value) || ABOUT_THE_DOCUMENT.test(name2) ? line2 : "x: Zz9#zz9Q";
};
function listUnder(lines, from, filler, push) {
  const block = { level: 0 };
  const found = [];
  let form;
  let opening = 0;
  let strong = false;
  let ruled = false;
  let blank = false;
  let asList = false;
  const item = ITEM.exec(lines[from])?.[1]?.length;
  const next = (i2) => {
    for (let j2 = i2 + 1; j2 < lines.length && j2 < i2 + 6; j2++) if (lines[j2].trim()) return lines[j2];
    return "";
  };
  const paragraph = (i2) => {
    const out = [];
    for (let j2 = i2; j2 < lines.length && out.length < 200 && lines[j2].trim(); j2++) out.push(asEntry(lines[j2]));
    return out;
  };
  let i = from + 1;
  for (; i < lines.length; i++) {
    const line2 = lines[i].replace(/\r$/, "");
    if (!line2.trim()) {
      endsBlock(block, line2, () => next(i));
      blank = true;
      continue;
    }
    const row2 = line2.trimStart().startsWith("|");
    if (row2 && RULE_ROW.test(line2)) {
      ruled = true;
      continue;
    }
    const named = !row2 && NAME_MARK2.test(line2);
    const fill = !row2 && filler(i) && (line2.trimStart().startsWith("<!--") || /:[ \t*_]*$/.test(line2) || !line2.replace(MARKUP_ONLY, " ").split(/\s+/).some(looksLikeAValue));
    if (HEADING.test(line2) || FENCE2.test(line2) || setextDepth(line2, lines[i + 1] ?? "") || !named && !fill && listOpener(line2)) break;
    if (!row2 && leadInLine(line2) && (leadLabel(line2) !== void 0 || !/:[ \t*_]*$/.test(line2) && line2.trim().split(/\s+/).length > 1)) break;
    if (item !== void 0 && (ITEM.exec(line2)?.[1]?.length ?? Infinity) <= item) break;
    if (row2 && RULE_ROW.test(lines[i + 1] ?? "")) {
      if (cellsOfLine(line2).some((c) => headerClass(normalizeHeader(c.text))?.class === "secret")) break;
      ruled = true;
      if (opening > 0) break;
    }
    if (row2 ? form !== void 0 && form !== "row" : form === "row" && !line2.trimStart().startsWith("<!--")) break;
    if (fill) {
      if (opening === 0 && listOpener(line2)) break;
      continue;
    }
    const at = MARK.exec(line2)[0].length;
    const listed = ITEM.test(line2);
    if (found.length === 0) asList = listed;
    const mark = (blank ? listed : asList) ? "- " : "";
    const shown2 = row2 ? "| a | b |" : named ? `${mark}x: y` : !/\s/.test(line2.slice(at).trim()) ? `${mark}x1` : blank ? line2 : `${mark}x: y`;
    if (endsBlock(block, shown2, () => next(i), () => paragraph(i))) break;
    blank = false;
    if (opening < 2) {
      const e = row2 ? rowEntry(line2, ruled) : namedEntry(line2, at) ?? tokenEntry(line2, at);
      if (!e || form && e.form !== form) break;
      form = e.form;
      strong ||= !e.weak;
      if (e.spans.length) opening++;
    } else strong ||= line2.split(/\s+/).some(looksLikeAValue);
    found.push([i, row2]);
  }
  if (opening < 2) return from + 1;
  if (!strong) return i;
  for (const [n3, row2] of found) valueOf(lines[n3].replace(/\r$/, ""), row2, (a, b) => push(n3, a, b));
  return i;
}
var CELL_LABEL = new RegExp(String.raw`(?<![\p{L}])(${patternOf(OPENER_FORMS)})(?:[ \t]+(?:is|are))?$`, "iu");
var SINGULAR = new RegExp(String.raw`^${patternOf(OPENER_FORMS.filter((f) => !f.line))}$`, "iu");
function columnLabel(cell) {
  if (cell.length > 160 || !/pass|log-?in|credential|kennwort/i.test(cell)) return void 0;
  const t = cell.replace(/\\\|/g, "|").replace(/[*_`]/g, "").replace(/\([^()]{0,80}\)/g, " ").replace(/[ \t]*[:=]?[ \t]*$/, "").trim();
  const m = CELL_LABEL.exec(t);
  if (!m) return void 0;
  const words = t.split(/\s+/).length;
  const sentence = /(?<![\p{L}])(?:is|are)$/iu.test(t);
  if (words > (sentence ? 20 : 6)) return void 0;
  return { sure: sentence || /[:=][ \t]*[*_`]*[ \t]*$/.test(cell) || !SINGULAR.test(m[1]) };
}
var SHEET_MARK = /^<!-- sheet:(.*) range:[A-Za-z0-9:]+ -->$/;
function sheetLines(lines) {
  const made = [];
  return (n3) => made[n3] ?? (made[n3] = (() => {
    const text2 = lines[n3].replace(/\r$/, "");
    let cells;
    const trimmed = text2.trim();
    const sheet = SHEET_MARK.exec(text2)?.[1];
    const row2 = trimmed.startsWith("|");
    let rule;
    return { text: text2, blank: !trimmed, sheet, row: row2, rule: () => rule ??= RULE_ROW.test(text2), trimmed, cells: () => cells ??= cellsOfLine(text2) };
  })());
}
function columns(lines, at, labelOf, words, push) {
  let sheet;
  const done = [];
  let head = -1;
  let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    const line2 = at(i);
    if (line2.sheet !== void 0) {
      sheet = line2.sheet;
      inTable = false;
      continue;
    }
    if (!line2.row) {
      inTable = false;
      continue;
    }
    if (!inTable) {
      inTable = true;
      head = i;
    }
    if (!words.test(line2.text)) continue;
    const cells = line2.cells();
    let filled = 0;
    for (const c of cells) if (c.text !== "") filled++;
    for (let k = 0; k < cells.length; k++) {
      if (i < (done[k] ?? 0)) continue;
      const label = labelOf(cells[k].text);
      if (!label) continue;
      const header = at(head).trimmed;
      const under = [];
      let strong = false;
      let j2 = i + 1;
      for (; j2 < lines.length; j2++) {
        const next = at(j2);
        if (next.blank) continue;
        if (next.sheet !== void 0) {
          if (next.sheet !== sheet) break;
          continue;
        }
        if (!next.row) break;
        if (next.rule()) continue;
        if (j2 + 1 < lines.length && at(j2 + 1).rule()) {
          if (next.trimmed === header) continue;
          break;
        }
        const row2 = next.cells();
        if (row2.length !== cells.length) break;
        const c = row2[k];
        if (!c.text) break;
        const tokens = c.text.split(/\s+/);
        const value = tokens.some(looksLikeAValue);
        if (tokens.length >= 8 && !value && /[.!?]$/.test(c.text)) continue;
        strong ||= value;
        under.push([j2, c.start, c.end]);
      }
      done[k] = j2;
      const named = filled > (cells[k].text !== "" ? 1 : 0);
      if (label.sure || named || strong) for (const [n3, a, b] of under) push(n3, a, b);
    }
  }
}
var spaced = (text2) => text2.replace(/(?<![\p{L}])(log)_(ins?)(?![\p{L}])/giu, "$1-$2").replace(new RegExp("(?<=\\p{L})_(?=\\p{L})", "gu"), " ");
function underscoreOpener(line2) {
  if (line2.length > 300 || !line2.includes("_") || listOpener(line2)) return void 0;
  return listOpener(spaced(line2));
}
function underscoreColumn(cell) {
  if (cell.length > 160 || !cell.includes("_") || columnLabel(cell)) return void 0;
  return columnLabel(spaced(cell));
}
function openedLists(text2) {
  const out = [];
  const written = /pass|log-?in|credential|kennwort/i;
  const joined = /pass|log[-_]?in|credential|kennwort/i;
  const plain2 = written.test(text2);
  const underscored = text2.includes("_") && joined.test(text2);
  if (!plain2 && !underscored) return out;
  const lines = text2.split("\n");
  const starts = [];
  let at = 0;
  for (const l of lines) {
    starts.push(at);
    at += l.length + 1;
  }
  const push = (n3, a, b) => {
    out.push({ class: "secret", kind: "password", rule: "secret.labelled", start: starts[n3] + a, end: starts[n3] + b });
  };
  const filler = fillers(lines);
  const older = (i) => {
    const line2 = lines[i].replace(/\r$/, "");
    const mark = /^[ \t]{0,3}#{1,6}[ \t]+/.exec(line2);
    if (mark) return headingLabel(line2.slice(mark[0].length).replace(/[ \t#]+$/, "")) !== void 0;
    return setextDepth(line2, lines[i + 1] ?? "") ? headingLabel(line2.trim()) !== void 0 : leadLabel(line2) !== void 0;
  };
  const listed = (n3, a, b) => {
    out.push({ class: "secret", kind: "listed", rule: "secret.listed", start: starts[n3] + a, end: starts[n3] + b });
  };
  const sheet = sheetLines(lines);
  const walk2 = (opens, labelOf, words) => {
    for (let i = 0, read2 = 0; i < lines.length; i++) if (i >= read2 && opens(lines[i].replace(/\r$/, ""))) read2 = listUnder(lines, i, filler, older(i) ? listed : push);
    columns(lines, sheet, labelOf, words, push);
  };
  if (plain2) walk2(listOpener, columnLabel, written);
  if (underscored) walk2(underscoreOpener, underscoreColumn, joined);
  return out;
}

// src/redact/scan.ts
var list = (v) => v === void 0 ? [] : Array.isArray(v) ? v : [v];
var lower = (v) => list(v).map((x) => x.trim().toLowerCase());
var escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function inScope(label, c) {
  const m = label.match;
  const content = m.column !== void 0 || m.words !== void 0;
  if (m.library !== void 0 && !lower(m.library).includes((c.library ?? "").toLowerCase())) return false;
  if (m.folder !== void 0) {
    const folder = (c.folder ?? (c.path ? c.path.replace(/\\/g, "/").split("/").slice(0, -1).join("/") : "")).replace(/\\/g, "/").toLowerCase();
    if (!lower(m.folder).some((f) => {
      const want = f.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      return folder === want || folder.startsWith(want + "/");
    })) return false;
  }
  if (m.heading !== void 0) {
    const have = (c.headings ?? []).map(normalizeHeader);
    if (!list(m.heading).map(normalizeHeader).some((h) => have.includes(h))) return false;
  }
  for (const [key2, value] of [["department", c.department], ["documentClass", c.documentClass]]) {
    const want = m[key2];
    if (want === void 0) continue;
    if (value === void 0 ? !content : !lower(want).includes(value.trim().toLowerCase())) return false;
  }
  return true;
}
var addColumn = (columns2, header, d) => {
  const h = normalizeHeader(header);
  columns2.set(h, [...columns2.get(h) ?? [], d]);
};
function withAbove(context, text2) {
  let heading = "";
  let about = "";
  for (let i = (context.headings?.length ?? 0) - 1; i >= 0 && !heading; i--) {
    const tier = headingLabel(context.headings[i]);
    if (tier === "listed") about = "## Secrets overview";
    else if (tier) heading = tier === "sure" ? keyLabel(context.headings[i]) ? "## API keys" : "## Passwords" : tier === "code" ? "## Door codes" : "## Certificates";
  }
  if (heading === "## API keys" && context.headings.some((h) => headingLabel(h) === "sure" && !keyLabel(h))) heading = "## Passwords";
  heading ||= about;
  const carried2 = context.above?.split("\n") ?? [];
  const isRow = (l) => l.startsWith("|") || l.startsWith("");
  const rows = carried2.filter(isRow).map((l) => l.startsWith("") ? l.slice(1) : l).join("\n");
  const delimited = carried2.some((l) => l.startsWith(""));
  const labels = [...heading ? [heading] : [], ...carried2.filter((l) => !isRow(l))].join("\n");
  const row2 = rows && !delimited ? /(?:^|\n)[ \t]*\|/.exec(text2) : null;
  if (!labels && !row2 && !delimited) return void 0;
  const own = labels || delimited ? /^(?:[ \t]*(?:#{1,6}[ \t][^\n]*)?\n)*/.exec(text2)[0].length : 0;
  const front = labels ? labels.length + 1 : 0;
  const at = delimited ? own : row2 ? Math.max(own, row2.index + (row2[0].startsWith("\n") ? 1 : 0)) : text2.length;
  const middle = row2 || delimited ? rows.length + 1 : 0;
  const full = text2.slice(0, own) + (labels ? `${labels}
` : "") + text2.slice(own, at) + (row2 || delimited ? `${rows}
` : "") + text2.slice(at);
  return { text: full, place: (p) => {
    if (p <= own) return p;
    const q = p - front;
    return q <= own ? own : q <= at ? q : q <= at + middle ? at : q - middle;
  } };
}
var HEAD_ALONE = /^(?:\*{0,2})(?:(?:admin|user|root|login|default|new|wi-?fi|network|panel|hmi) )?(?:password|passwd|passphrase|passcode|passwort|kennwort)s?(?:\*{0,2}):?$/i;
var PLACEHOLDER2 = /\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):[^\]\n]{0,120}\]/g;
var AS_RELEASED = "";
function scan(text2, context = {}, options = {}) {
  const policy = options.policy ?? defaultPolicy();
  const labels = policy.labels.filter((l) => inScope(l, context));
  const mark = context.above?.indexOf(AS_RELEASED) ?? -1;
  if (mark >= 0) context = { ...context, above: context.above.slice(0, mark) };
  const whole = text2;
  const above = context.column === void 0 ? withAbove(context, text2) : void 0;
  if (above) text2 = above.text;
  const table = /[|,;\t]/.test(text2);
  const cardHeader = (h) => cardHeaders().has(h);
  const cardCells = table && /\d{4}/.test(text2) ? [...declaredCells(text2, cardHeader), ...declaredRows(text2, cardHeader)].sort((a, b) => a.start - b.start) : [];
  const cardStarts = cardCells.map((c) => c.start);
  const oneCardCell = context.column !== void 0 && cardHeader(normalizeHeader(context.column));
  const found = [...patternSpans(text2, policy.allow, (start, end) => {
    if (oneCardCell) return true;
    const c = cardCells[after(cardStarts, start) - 1];
    return !!c && end <= c.end;
  })];
  if (context.column === void 0) for (const s of openedLists(text2)) found.push(s);
  if (table || context.column !== void 0) {
    const columns2 = /* @__PURE__ */ new Map();
    for (const l of labels) for (const header of list(l.match.column)) addColumn(columns2, header, { class: l.class, kind: l.name, rule: "structure.column", label: l.name, ...l.fromProject ? { fromProject: true } : {} });
    const wanted = (h) => columns2.has(h) || !!headerClass(h);
    const declared = (h) => {
      const own = headerClass(h);
      return [...own ? [own] : [], ...columns2.get(h) ?? []];
    };
    if (table) for (const cell of [...declaredCells(text2, wanted), ...declaredRows(text2, wanted)]) for (const d of declared(cell.header)) {
      if (d.class === "secret" && d.label === void 0 && notAValue(text2.slice(cell.start, cell.end), cell.header)) continue;
      found.push({ ...d, start: cell.start, end: cell.end });
    }
    if (context.column !== void 0 && text2.length) for (const d of declared(normalizeHeader(context.column))) found.push({ ...d, start: 0, end: text2.length });
  }
  if (above) {
    for (let i = found.length - 1; i >= 0; i--) {
      const f = found[i];
      const start = above.place(f.start);
      const end = above.place(f.end);
      if (end <= start) found.splice(i, 1);
      else found[i] = { ...f, start, end };
    }
    text2 = whole;
  }
  const under = context.headings?.[context.headings.length - 1];
  if (under && HEAD_ALONE.test(under)) {
    const span = loneValue(text2, 0);
    if (span) found.push({ class: "secret", kind: "password", rule: "secret.labelled", start: span[0], end: span[1] });
  }
  for (const l of labels) {
    const extra = { class: l.class, kind: l.name, label: l.name, ...l.fromProject ? { fromProject: true } : {} };
    for (const word2 of list(l.match.words)) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(word2.trim()).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "giu");
      for (let m = re.exec(text2); m; m = re.exec(text2)) found.push({ ...extra, rule: "policy.words", start: m.index, end: m.index + m[0].length });
    }
    if (l.match.column === void 0 && l.match.words === void 0 && l.match.tableColumn === void 0 && text2.length) found.push({ ...extra, rule: "policy.label", start: 0, end: text2.length });
  }
  const taken = [];
  if (text2.includes("[")) for (let m = new RegExp(PLACEHOLDER2.source, "g"), x = m.exec(text2); x; x = m.exec(text2)) taken.push([x.index, x.index + x[0].length]);
  const phrases = new Set((policy.allow.phrases ?? []).map((p) => p.toLowerCase()));
  const takenStarts = taken.map(([a]) => a);
  const meets = (f) => {
    const t = taken[after(takenStarts, f.end - 1) - 1];
    return !!t && f.start < t[1];
  };
  const kept3 = found.filter((f) => f.end > f.start && !meets(f) && !(f.class === "personal" && phrases.has(text2.slice(f.start, f.end).toLowerCase())));
  if (context.librarySensitive === true && text2.length) kept3.push({ class: "sensitive", kind: "library", rule: "library.sensitive", start: 0, end: text2.length });
  return kept3.sort((a, b) => a.start - b.start || b.end - a.end);
}

// src/redact/contents.ts
var LEAST = 3;
var GAP = 200;
var FRONT = 100;
var NUMBER = /^(?:(?:chapter|section)[ \t]+)?((?:\d{1,3}|[A-Z](?=\.\d))(?:\.\d{1,3}){0,5})(?![\p{L}\p{N}])[.)]?(?:[ \t]+|$)/iu;
var BACK_MATTER = /^(?:appendix|annex)(?![\p{L}])/iu;
var BULLET = /^(?:[-*+•][ \t]+)/;
var HEADING2 = /^[ \t]{0,3}(#{1,6})[ \t]+(.*)$/;
var PROOF_HEADING = /^(?:table of contents|contents|index)$/i;
var UNDERLINE = /^[ \t]{0,3}(?:={3,}|-{3,})[ \t]*$/;
var leader = (c) => c === " " || c === "	" || c === "." || c === "\u2026" || c === "\xB7" || c === "\xA0";
function entryOf(line2, at, index) {
  if (line2.length > 300) return void 0;
  let end = line2.length;
  while (end > 0 && /\s/.test(line2[end - 1])) end--;
  let from = end;
  while (from > 0 && line2.charCodeAt(from - 1) >= 48 && line2.charCodeAt(from - 1) <= 57) from--;
  const digits = end - from;
  if (digits < 1 || digits > 4 || digits > 1 && line2[from] === "0") return void 0;
  let cut2 = from;
  let dots = 0;
  let gap = false;
  while (cut2 > 0 && leader(line2[cut2 - 1])) {
    const c = line2[--cut2];
    if (c === ".") dots++;
    else gap = true;
  }
  if (!gap && dots < 2) return void 0;
  let head = line2.slice(0, cut2).trim().replace(BULLET, "");
  if (!head || head.startsWith("|") || head.startsWith("#") || head.includes("=")) return void 0;
  const m = NUMBER.exec(head);
  const number = m ? m[1].split(".") : void 0;
  if (m) head = head.slice(m[0].length);
  const title = head.trim();
  if (title.length > 150 || !new RegExp(`^["'\u201C(\\[]?\\p{L}`, "u").test(title) || /[:\-–—]$/.test(title)) return void 0;
  return { line: index, title, ...number ? { number } : {}, page: Number(line2.slice(from, end)), start: at + from, end: at + end };
}
function follows(a, b) {
  const ones = (from) => b.slice(from).every((x) => x === "1" || x === "0");
  if (b.length > a.length && a.every((x, i) => x === b[i]) && ones(a.length)) return true;
  for (let k = 0; k < a.length && k < b.length; k++) {
    const next = /^\d+$/.test(a[k]) ? String(Number(a[k]) + 1) : String.fromCharCode(a[k].charCodeAt(0) + 1);
    if (a.slice(0, k).every((x, i) => x === b[i]) && b[k] === next && ones(k + 1)) return true;
  }
  return false;
}
function numberedInSequence(entries) {
  let last;
  let deep = 0;
  for (const e of entries) {
    if (!e.number) {
      if (BACK_MATTER.test(e.title)) continue;
      return false;
    }
    if (last && !follows(last, e.number)) return false;
    last = e.number;
    if (e.number.length >= 2) deep++;
  }
  return deep >= 2;
}
var plain = (s) => s.replace(/^[ \t]*(?:#{1,6}[ \t]+)?(?:\*\*|__)?/, "").replace(NUMBER, "").replace(/[ \t#*_.:;,]+$/, "").replace(/\s+/g, " ").toLowerCase();
function contentsPages(text2, headings = []) {
  if (headings.some((h) => headingLabel(h) !== void 0)) return [];
  const lines = text2.split("\n");
  const offsets = [];
  let at = 0;
  for (const l of lines) {
    offsets.push(at);
    at += l.length + 1;
  }
  const out = [];
  let lastSeen;
  const standsAgain = (title, after5) => {
    if (!lastSeen) {
      lastSeen = /* @__PURE__ */ new Map();
      for (let i = 0; i < lines.length; i++) if (lines[i].length <= 200) {
        const p = plain(lines[i].trim());
        if (p) lastSeen.set(p, i);
      }
    }
    return (lastSeen.get(title) ?? -1) > after5;
  };
  const open = [];
  let led = false;
  let above;
  for (let i = 0; i < lines.length; ) {
    const line2 = lines[i];
    const t = line2.trim();
    if (!t) {
      i++;
      continue;
    }
    const first = entryOf(line2, offsets[i], i);
    if (!first) {
      const h = HEADING2.exec(line2.replace(/\r$/, ""));
      const depth = h ? h[1].length : setextDepth(line2, lines[i + 1] ?? "");
      if (depth) {
        while (open.length && open[open.length - 1].depth >= depth) open.pop();
        const words = (h ? h[2] : t).replace(/[ \t#]+$/, "");
        open.push({ depth, labels: headingLabel(words) !== void 0 });
        led = false;
        above = words;
        i += h ? 1 : 2;
        continue;
      }
      if (leadLabel(line2.replace(/\r$/, "")) !== void 0) led = true;
      if (!UNDERLINE.test(line2)) above = t;
      i++;
      continue;
    }
    const entries = [first];
    let j2 = i + 1;
    for (; j2 < lines.length; j2++) {
      if (!lines[j2].trim()) continue;
      const e = entryOf(lines[j2], offsets[j2], j2);
      if (!e) break;
      entries.push(e);
    }
    i = j2;
    const covered = led || open.some((o) => o.labels);
    const head = (above ?? headings[headings.length - 1] ?? "").replace(/^[#* \t]+|[#*: \t]+$/g, "");
    above = lines[entries[entries.length - 1].line].trim();
    if (entries.length < LEAST || covered || headingLabel(head) !== void 0) continue;
    if (entries.some((e, k) => k > 0 && (e.page < entries[k - 1].page || e.page - entries[k - 1].page > GAP))) continue;
    let proven = PROOF_HEADING.test(head) && first.page < FRONT || numberedInSequence(entries);
    if (!proven) {
      const again = /* @__PURE__ */ new Set();
      const end = entries[entries.length - 1].line;
      for (const e of entries) {
        const p = plain(e.title);
        if (p.replace(/[^\p{L}]/gu, "").length >= 4 && standsAgain(p, end)) again.add(p);
        if (again.size >= 2) {
          proven = true;
          break;
        }
      }
    }
    if (proven) for (const e of entries) out.push([e.start, e.end]);
  }
  return out;
}

// src/redact/released-rules.ts
var lazy2 = (make) => {
  let v;
  return () => v ??= make();
};
var globals2;
var each2 = (re, text2, fn) => {
  let r = (globals2 ??= /* @__PURE__ */ new WeakMap()).get(re);
  if (!r) {
    r = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    globals2.set(re, r);
  }
  for (let at = 0; ; ) {
    r.lastIndex = at;
    const m = r.exec(text2);
    if (!m) return;
    at = r.lastIndex + (m[0].length === 0 ? 1 : 0);
    fn(m);
  }
};
var groupSpan2 = (m, group = 1, tail3 = 0) => {
  const v = m[group];
  const end = m.index + m[0].length - tail3;
  return [end - v.length, end];
};
var keyShapes2 = lazy2(() => [
  ["api-key", /(?<![A-Za-z0-9_-])sk-(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}/],
  ["api-key", /(?<![A-Za-z0-9_])(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/],
  ["token", /(?<![A-Za-z0-9_])gh[pousr]_[A-Za-z0-9]{20,}/],
  ["token", /(?<![A-Za-z0-9_])github_pat_[A-Za-z0-9_]{20,}/],
  ["token", /(?<![A-Za-z0-9_])hf_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{20,}/],
  ["api-key", /(?<![A-Za-z0-9_])AIza[A-Za-z0-9_-]{30,}/],
  ["api-key", /(?<![A-Za-z0-9_])AQ\.[A-Za-z0-9_-]{30,}/],
  ["api-key", /(?<![A-Za-z0-9_-])xai-[A-Za-z0-9]{20,}/],
  ["api-key", /(?<![A-Za-z0-9_-])gsk_[A-Za-z0-9]{20,}/],
  ["token", /(?<![A-Za-z0-9_])narjob_[A-Fa-f0-9]{24,}/],
  ["token", /(?<![A-Za-z0-9_])(?:nar|ncx|ncsb|nrl|nb)_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{16,}/],
  ["token", /(?<![A-Za-z0-9_-])xox[abposr]-(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{10,}/],
  ["access-key", /(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])/],
  ["token", /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{10,}/],
  ["token", /(?<![A-Za-z0-9_])npm_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}/],
  ["webhook", /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]{6,40}\/[A-Za-z0-9]{6,40}\/[A-Za-z0-9]{16,}/],
  ["access-key", /(?<![A-Za-z0-9_])AccountKey=[A-Za-z0-9+/]{40,}={0,2}/],
  ["token", /(?<![A-Za-z0-9_])whsec_[A-Za-z0-9]{24,}/],
  ["api-key", /(?<![A-Za-z0-9_.-])SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{30,}/],
  ["token", /(?<![A-Za-z0-9_-])glpat-[A-Za-z0-9_-]{20,}/],
  ["token", /(?<![A-Za-z0-9_.-])ya29\.[A-Za-z0-9_-]{30,}/],
  ["token", /(?<![A-Za-z0-9_])shp(?:at|ss|ca|pa)_[A-Fa-f0-9]{32,}/],
  ["api-key", /(?<![A-Za-z0-9])SK[0-9a-f]{32}(?![A-Za-z0-9])/],
  ["token", /(?<![A-Za-z0-9_-])[MNO][A-Za-z0-9_-]{23,27}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,40}/],
  ["token", /(?<![A-Za-z0-9_])\d{8,10}:AA[A-Za-z0-9_-]{32,35}(?![A-Za-z0-9_-])/],
  ["token", /(?<![A-Za-z0-9_-])pypi-[A-Za-z0-9_-]{50,}/],
  ["token", /(?<![A-Za-z0-9_])dop_v1_[a-f0-9]{64}/],
  ["token", /(?<![A-Za-z0-9_])r8_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}/],
  ["api-key", /(?<![A-Za-z0-9_-])pplx-(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}/],
  ["private-key", /(?<![A-Za-z0-9_-])AGE-SECRET-KEY-1[A-Z0-9]{50,}/],
  ["api-key", /(?<![A-Za-z0-9_-])key-[a-f0-9]{32}(?![A-Za-z0-9])/],
  ["webhook", /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{6,25}\/[A-Za-z0-9_-]{30,}/],
  ["webhook", /https:\/\/[a-z0-9.-]{1,60}\.webhook\.office\.com\/webhookb2\/[A-Za-z0-9@/-]{30,}/]
]);
var SAS_SIG2 = /[?&](?:sv|se|sp|sr)=[^\s"'<>]{1,300}?&sig=([A-Za-z0-9%+/=]{30,200})/;
var PLACEHOLDER_KEY2 = /…|\.\.\.|<|«|xxxx|example/i;
var PLACEHOLDER_VALUE2 = /…|\.\.\.$|«|»|xxxx|^x{3,}$/i;
var VARIABLE_NAME2 = /^`?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+`?$/;
function shapedKeys2(text2, out) {
  for (const [kind, re] of keyShapes2()) each2(re, text2, (m) => {
    const end = m.index + m[0].length;
    if (PLACEHOLDER_KEY2.test(m[0]) || /^(?:…|\.\.\.|<|«)/.test(text2.slice(end, end + 3))) return;
    const lead = m[0].startsWith("AccountKey=") ? "AccountKey=".length : 0;
    out.push({ class: "secret", kind, rule: "secret.key-shape", start: m.index + lead, end });
  });
}
var KEY_MARK2 = /-----(BEGIN|END) [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;
var B64_TOKEN2 = /^[A-Za-z0-9+/]+={0,2}$/;
var PEM_HEADER2 = /^(?:Proc-Type|DEK-Info|Version|Comment|MessageID|Charset):/;
function keyBodyLine2(line2) {
  const t = line2.trim();
  if (!t || PEM_HEADER2.test(t)) return true;
  const tokens = t.split(/(?:[ \t]|\\[rn])+/).filter(Boolean);
  return tokens.every((x) => B64_TOKEN2.test(x) && (tokens.length === 1 || x.length >= 16));
}
function bodyAfter2(text2, from) {
  const same5 = /(?:\\[rn]|[A-Za-z0-9+/=]{16,}|[A-Za-z0-9+/=]+(?=\\[rn]|\r?\n|$)|[ \t\r])*/y;
  same5.lastIndex = from;
  same5.exec(text2);
  let end = same5.lastIndex;
  if (end < text2.length && text2[end] !== "\n") return end;
  for (let at = end + 1; at <= text2.length; ) {
    const nl = text2.indexOf("\n", at);
    const stop = nl < 0 ? text2.length : nl;
    const line2 = text2.slice(at, stop);
    if (!keyBodyLine2(line2)) break;
    if (line2.trim()) end = stop;
    at = stop + 1;
  }
  return end;
}
function bodyBefore2(text2, at, floor) {
  const seg = text2.slice(floor, at);
  let start = seg.length;
  let to = seg.length;
  let first = true;
  for (; ; ) {
    const nl = to > 0 ? seg.lastIndexOf("\n", to - 1) : -1;
    const line2 = seg.slice(nl + 1, to);
    if (keyBodyLine2(line2)) {
      if (line2.trim() || first) start = nl + 1;
    } else {
      if (first) {
        let i = line2.length;
        while (i > 0 && /[A-Za-z0-9+/=\\]/.test(line2[i - 1])) i--;
        if (line2.length - i >= 16) start = nl + 1 + i;
      }
      break;
    }
    if (nl < 0) break;
    to = nl;
    first = false;
  }
  return floor + start;
}
function privateKeys2(text2, out) {
  const marks = [];
  each2(KEY_MARK2, text2, (m) => marks.push({ begin: m[1] === "BEGIN", start: m.index, end: m.index + m[0].length }));
  const nextEnd = new Array(marks.length);
  for (let i = marks.length - 1, n3 = -1; i >= 0; i--) {
    if (!marks[i].begin) n3 = i;
    nextEnd[i] = n3;
  }
  let done = 0;
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m.start < done) continue;
    let start = m.start;
    let stop;
    if (m.begin) stop = nextEnd[i] >= 0 ? marks[nextEnd[i]].end : bodyAfter2(text2, m.end);
    else {
      start = bodyBefore2(text2, m.start, done);
      stop = m.end;
    }
    out.push({ class: "secret", kind: "private-key", rule: "secret.private-key", start, end: stop });
    done = stop;
  }
}
var MATERIAL2 = /^[A-Za-z0-9+/]{32,120}={0,2}$/;
var LONG_MATERIAL2 = /^[A-Za-z0-9+/]{200,}={0,2}$/;
var HEX_ONLY2 = /^(?:[0-9a-f]+|[0-9A-F]+)={0,2}$/;
var LINE_MARK2 = /^(?:(?:>|[-*+]|\d{1,4}[.):])[ \t]+|>)+/;
var QUOTED_PIECE2 = /^[^"'|]{0,40}["']([A-Za-z0-9+/]{16,}={0,2})(?:\\[rn])?["'][ \t]*[+.,;)\\]{0,4}$/;
var fragment2 = (t) => t.length >= 4 && t.length <= 120 && B64_TOKEN2.test(t) && (/[0-9+/=]/.test(t) || /[a-z][A-Z]/.test(t));
function random642(t) {
  let lower3 = 0;
  let upper = 0;
  let digit = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c >= 97 && c <= 122) lower3++;
    else if (c >= 65 && c <= 90) upper++;
    else if (c >= 48 && c <= 57) digit++;
  }
  return lower3 >= t.length * 0.15 && upper >= t.length * 0.15 && digit >= t.length * 0.05;
}
function keyMaterial2(text2, out) {
  if (text2.length < 96) return;
  const lines = [];
  for (let at = 0; at <= text2.length; ) {
    const nl = text2.indexOf("\n", at);
    const stop = nl < 0 ? text2.length : nl;
    const raw = text2.slice(at, stop);
    const trimmed = raw.trim();
    if (trimmed) {
      const first = at + (raw.length - raw.trimStart().length);
      let t = trimmed;
      let from = 0;
      let whole = true;
      if (t.startsWith("|")) {
        const cell = cellsOfLine2(raw).find((c) => MATERIAL2.test(c.text) && !HEX_ONLY2.test(c.text));
        if (cell) {
          lines.push({ t: cell.text, start: at + cell.start, end: at + cell.end, whole: false });
          at = stop + 1;
          continue;
        }
      }
      const mark = LINE_MARK2.exec(t);
      if (mark) {
        from = mark[0].length;
        t = t.slice(from);
        whole = false;
      }
      const q = t.length <= 400 ? QUOTED_PIECE2.exec(t) : null;
      if (q) {
        from += t.indexOf(q[1]);
        t = q[1];
        whole = false;
      }
      lines.push({ t, start: first + from, end: first + from + t.length, whole });
    }
    at = stop + 1;
  }
  const is = (i) => MATERIAL2.test(lines[i].t) && !HEX_ONLY2.test(lines[i].t);
  const push = (start, end) => {
    out.push({ class: "secret", kind: "key-material", rule: "secret.key-material", start, end });
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.t.length >= 200 && LONG_MATERIAL2.test(l.t) && !HEX_ONLY2.test(l.t) && random642(l.t)) {
      push(l.start, l.end);
      continue;
    }
    if (!is(i)) continue;
    let j2 = i;
    while (j2 + 1 < lines.length && is(j2 + 1)) j2++;
    if (j2 - i >= 2 && random642(lines.slice(i, j2 + 1).map((x) => x.t).join(""))) {
      const a = i > 0 && fragment2(lines[i - 1].t) ? i - 1 : i;
      const b = j2 + 1 < lines.length && fragment2(lines[j2 + 1].t) ? j2 + 1 : j2;
      let whole = true;
      for (let k = a; k <= b; k++) whole &&= lines[k].whole;
      if (whole) push(lines[a].start, lines[b].end);
      else for (let k = a; k <= b; k++) push(lines[k].start, lines[k].end);
    }
    i = j2;
  }
}
var URL_PASSWORD2 = /\b[a-z][a-z0-9+.-]{1,30}:\/\/[^\s/:@'"<>]*:([^\s/@'"<>]{1,200})@/i;
var AUTH_HEADER2 = /\b(?:proxy-)?authorization["']?\s*[:=]\s*["']?(?:(?:bearer|basic|token|apikey)\s+)?((?=[A-Za-z0-9._~+/=-]*[0-9=+/])[A-Za-z0-9._~+/=-]{8,})/i;
var KEY_HEADER2 = /\bx-(?:api-key|goog-api-key|auth-token)["']?\s*[:=]\s*["']?((?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]{8,})/i;
var BASIC_HEADER2 = /\b(?:proxy-)?authorization["']?\s*[:=]\s*["']?basic[ \t]{1,4}([^\s"'<>…]{8,400})/i;
var BEARER2 = /\bbearer\s+((?=[A-Za-z0-9._~+/=-]*\d)(?=[A-Za-z0-9._~+/=-]*[A-Za-z])[A-Za-z0-9._~+/=-]{16,})/i;
var prose2 = lazy2(() => new Set("to the a an is are and or of for in on by at with from as if it this that your you be been being not no can will must may should has have had when which who see required needed protected protection used set changed entered requested correct incorrect wrong lost forgotten displayed shown enabled disabled contact ask refer obtain request provided available kept stored issued held given sent listed found located managed reset updated rotated same unique their our his her its none na tbd blank leave empty unknown different confidential secret sensitive private never always only also then than so but per via using use uses should would could might do does did done any all each every other another new old current previous there here where what how why yes optional mandatory default custom strong weak long short valid invalid expired active inactive".split(/\s+/)));
var DESCRIBING2 = /(?:ed|ing|able|ible|al|ive|ous|ly|ent|ant|ful|less|ic|ary|tion|ment)$/i;
var INSTRUCTION2 = /^(?:see|ask|rotate|change|use|enter|set|keep|contact|store|request|never|do|choose|create|update|reset|write|replace|type)$/i;
var SURE_HEAD2 = /(pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot[ _-]de[ _-]passe|(?<![A-Za-z])clave|(?:master|licen[cs]e|encryption|recovery|signing)[ _-]?keys?|access[ _-]key(?![ _-]?code)|api[ _-]?keys?|private[ _-]?key|secret[ _-]?(?:access[ _-]?)?key|(?:network|wi-?fi|wpa2?|wlan)[ _-]key|secret|(?:(?:access|auth|refresh|bearer)[ _-]?)?token|credentials?)(?![a-z])/i;
var ACCESS_WORD2 = String.raw`(?:access|door|gate|alarm|lock|safe|key[ -]?pad|entry|security|wi-?fi|panel|vault|padlock|key[ -]?safe|lockbox|unlock|override|admin|engineer|supervisor)`;
var codeHead2 = lazy2(() => new RegExp(String.raw`(?<![A-Za-z])(?:${ACCESS_WORD2}(?:[ _-]|[ \t]{0,3}[-–—][ \t]{0,3})(?:key[ -]?code|code|combination|combo|pin)s?|key-?codes?|(?:code|combination|pin)[ \t]+(?:for|to|of)[ \t]+(?:the[ \t]+)?(?:[a-z]+[ \t]+){0,2}?${ACCESS_WORD2}(?:[ \t]+(?:panel|keypad|box|door|gate|room|store|system)(?![a-z]))?(?:[ \t]+[A-Za-z0-9]{1,2}(?=[ \t]{0,3}[:=]))?)(?![a-z])`, "i"));
var PASS_CODE2 = /(?<![A-Za-z])pass[ -]?codes?(?![a-z])/i;
var PIN_HEAD2 = /(?<![A-Za-z])(?:PIN(?:[ -](?:code|number))?|[Pp]in[ -](?:code|number))(?![A-Za-z])/;
var COLON_CODE2 = /(?<![A-Za-z])(?:[Pp]in|[Cc]ombination(?:[ -]lock)?|(?:[Dd]oor|[Gg]ate|[Aa]larm|[Ss]afe|[Kk]ey[ -]?pad|[Ll]ockbox|DOOR|GATE|ALARM|SAFE))(?=["'”*_\x60]{0,3}[ \t]{0,4}[:=])/;
var codeFirst2 = lazy2(() => new RegExp(String.raw`(?<![\d.,A-Za-z-])(\d{3,10}[#*]?)[ \t]{1,3}(?:is|was)[ \t]{1,3}(?:the|our|your)[ \t]{1,3}(?:new[ \t]{1,3})?${ACCESS_WORD2}[ _-](?:code|combination|pin)(?![a-z])`, "i"));
var VALUE_FIRST2 = /(?<![^\s:])([^\s|,;"'\x60]{6,100})[ \t]{1,3}(?:is|was)[ \t]{1,3}(?:the|our|your)[ \t]{1,3}(?:[a-z]{2,12}[ \t]{1,3})?(?:password|passcode|passphrase)(?![a-z])/i;
var CLOSE2 = String.raw`["'”’*_\x60\]]{0,3}[ \t]{0,4}(?:\([^)\n]{0,40}\)[ \t]{0,4}|\[[^\]\n]{0,30}\][ \t]{0,4})?(?:\/[ \t]{0,2}(?:PIN|user(?:name)?|login|key|pass[ -]?code|password)(?![A-Za-z])[ \t]{0,4})?`;
var QUALIFIER2 = String.raw`(?:[ \t]{0,4}(?<=[ \t])(?:used[ \t]{1,4})?(?:for|to|of|on|at|in)[ \t]{1,4}[^:=\n|.;!?]{1,60}?|,[ \t]{0,4}(?:the[ \t]{1,4})?(?:admin|user|root|operator|service|default|guest)(?:[ \t]{1,4}(?:account|user|login|panel))?)?`;
var SEPARATOR2 = String.raw`(\bis\b(?:[ \t]{1,4}now\b)?(?:[ \t]{0,4}:)?|(?:(?:has|have)[ \t]+been[ \t]+|was[ \t]+|will[ \t]+be[ \t]+)?(?:set|changed|reset|updated)[ \t]+to(?![A-Za-z])(?:[ \t]{0,4}:)?|was(?![A-Za-z])|would[ \t]{1,4}be(?![A-Za-z])|(?:\.[ \t]?){2,}[ \t]{0,4}:?|:=|=>|->|→|:|=|;|(?<=[ \t])[-–—](?=[ \t\r\n]|$))`;
var tail2 = lazy2(() => new RegExp(CLOSE2 + String.raw`(?:${QUALIFIER2}["'”’*_\x60]{0,3}[ \t]{0,4}${SEPARATOR2})?[ \t]{0,8}(?:\*{1,2}[ \t]{0,4})?`, "iy"));
function afterLabel2(text2, headEnd) {
  const re = tail2();
  re.lastIndex = headEnd;
  const m = re.exec(text2);
  const at = m ? re.lastIndex : headEnd;
  const raw = (m?.[1] ?? "").toLowerCase();
  const separator = !raw ? "" : /^(?:is|has|have|was|will|would|set|changed|reset|updated)/.test(raw) ? "is" : raw;
  if (separator) {
    const rest = /[ \t*_]{0,8}\r?\n(?:[ \t]{0,40}\r?\n){0,4}[ \t]{0,12}(?:(?:[-*+]|>|\d{1,3}[.)])[ \t]{1,4})?(?:\*{1,2})?(?:(?:value|current|password|pw)[ \t]{0,4}[:=][ \t]{0,4})?/iy;
    rest.lastIndex = at;
    const n3 = rest.exec(text2);
    if (n3 && !/^[#|]/.test(text2.slice(rest.lastIndex, rest.lastIndex + 1))) return { at: rest.lastIndex, separator, nextLine: true };
  }
  return { at, separator, nextLine: false };
}
var strongShape2 = (v) => /\d/.test(v) || /[!@#$%^&*+=?~<>{}[\]\\]/.test(v) || /[a-z][A-Z]/.test(v);
var BLANK3 = /^(?:\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):|\$\(|<[^>\n]{0,60}>|\{\{[^}\n]{0,60}\}\}|\$\{[^}\n]{0,60}\}|\$[A-Z_][A-Z0-9_]{2,}\b)/;
var CODE_TEXT2 = /^[A-Za-z_$][\w$]*(?:\.[\w$]+)*[([]|<[A-Za-z_-]{1,30}>/;
function sureValue2(text2, at, separator, head, nextLine) {
  const rest = text2.slice(at, at + 300);
  if (BLANK3.test(rest)) return null;
  const quoted = /^(["'“‘\x60])([^"'“”‘’\x60\n]{3,120})(["'”’\x60])/.exec(rest);
  const needsShape = /(?:key|secret|token|credentials?|clave)s?$/i.test(head);
  if (quoted) {
    const v = quoted[2];
    return prose2().has(v.toLowerCase()) || PLACEHOLDER_VALUE2.test(v) || BLANK3.test(v) || VARIABLE_NAME2.test(v) || needsShape && !strongShape2(v) ? null : [at + 1, at + 1 + v.length];
  }
  const m = /^[^\s|,;]{1,200}/.exec(rest);
  if (!m) return null;
  const token = m[0].replace(/[.:)\]"'”’\x60*]+$/, "");
  if (token.length < 3) return null;
  if (/^[*•·_x.\-–]+$/i.test(token) || PLACEHOLDER_VALUE2.test(m[0]) || CODE_TEXT2.test(token) || VARIABLE_NAME2.test(token)) return null;
  const bare2 = token.toLowerCase();
  const after5 = rest.slice(token.length);
  const endsHere = /^[.!)\]"'”’\x60*]*[ \t]*(?:\r?$|\r?\n|\||,|;|\()/.test(after5) || /^\.[ \t]+[A-Z]/.test(after5);
  const phrase = /phrase/i.test(head);
  if (phrase && separator !== "is") {
    const line2 = /^[^\n|]{3,200}/.exec(rest)?.[0].replace(/[.;,)]?\s*$/, "") ?? "";
    const words = line2.split(/[ \t]+/);
    if (words.length >= 3 && words.length <= 10 && words.every((w) => /^[A-Za-z][A-Za-z-]*\d{0,4}$/.test(w)) && !INSTRUCTION2.test(words[0]) && words.slice(1).every((w) => !prose2().has(w.toLowerCase()))) return [at, at + line2.length];
  }
  if (prose2().has(bare2)) return null;
  if (strongShape2(token)) return [at, at + token.length];
  if (needsShape) return null;
  if (nextLine) return endsHere ? [at, at + token.length] : null;
  if (separator === "is") return endsHere && /^[A-Za-z]{4,}$/.test(token) && !DESCRIBING2.test(token) ? [at, at + token.length] : null;
  return endsHere ? [at, at + token.length] : null;
}
var CODE_VALUE2 = /["'“\x60]?([#*]?\d(?:[ -]?\d){2,9}[#*]?)(?![\d.,]\d)(?![A-Za-z0-9])(?![ \t]{0,2}(?:mm|cm|Nm|kg|kN|bar|psi|°|%)(?![A-Za-z]))/y;
var PIN_VALUE2 = /["'“\x60]?(\d{3,8})(?![\d]|[.,]\d|[ \t]*(?:mm|cm|m\b|in\b|°|Nm|kg|kN|bar|psi|V\b|A\b|%))(?![A-Za-z])/y;
var enterCode2 = lazy2(() => new RegExp(String.raw`(?<![A-Za-z])(?:enter|entering|type in|typing in|key in|keying in|punch in)(?:[ \t]{1,4}(?:the|this|a|your))?(?:[ \t]{1,4}${ACCESS_WORD2})?[ \t]{1,4}code(?![a-z])[ \t]*(?:\bis\b[ \t]*|[:=][ \t]*)?([#*]?\d(?:[ -]?\d){2,7}[#*]?)(?![\d.,]\d)(?![A-Za-z0-9])`, "i"));
var MARKUP2 = /<([A-Za-z0-9_:.-]{0,40}(?:password|passwd|pwd|secret|token|api[_-]?key)[A-Za-z0-9_.-]{0,40})(?:[ \t][^<>\n]{0,100})?>([^<>\n]{3,200})<\/\1>/i;
var OPTION2 = /(?<![A-Za-z0-9-])--[a-z0-9-]{0,30}(?:password|passwd|pwd|secret|token|api-?key)[ \t]{1,4}(?!-)["']?([^\s"'|;&]{3,200})/i;
var MYSQL_P2 = /(?<![A-Za-z])mysql[a-z_]{0,12}(?![A-Za-z])[^\n]{0,200}?[ \t]-p([^\s'"-][^\s'"]{2,200})/;
var CURL_U2 = /(?<![A-Za-z])curl(?![A-Za-z])[^\n]{0,200}?[ \t](?:-u|--user)[ \t]{1,4}["']?[^\s:'"]{1,80}:([^\s'"]{1,200})/;
var SSHPASS2 = /(?<![A-Za-z])(?:sshpass|docker[ \t]{1,4}login(?![A-Za-z])[^\n]{0,160}?)[ \t]{1,4}-p[ \t]{0,4}["']?([^\s"'|;&-][^\s"'|;&]{2,200})/;
var NET_USE_BEFORE2 = /(?<![A-Za-z])net[ \t]{1,4}use(?![A-Za-z])[^\n]{0,200}?[ \t]([^\s/\\"'][^\s"']{2,200})[ \t]{1,4}\/user:/i;
var NET_USE_AFTER2 = /(?<![A-Za-z])net[ \t]{1,4}use(?![A-Za-z])[^\n]{0,200}?\/user:[^\s"']{1,80}[ \t]{1,4}([^\s/\\"'][^\s"']{2,200})/i;
var ENV_NAME3 = /(?<![A-Za-z0-9_])((?:[A-Z0-9]{0,30}_){0,6}(?:[A-Z0-9]{0,30}(?:SECRET|PASSWORD|PASSWD|TOKEN)(?!S)[A-Z0-9]{0,30}(?:_[A-Z0-9]{1,30}){0,6}|[A-Z0-9]{1,30}_KEY(?![A-Z0-9_])))[ \t]{0,4}[:=][ \t]{0,4}["']?([^\s"',;|]{3,200})/;
var COOKIE2 = /(?<![A-Za-z-])(?:set-)?cookie[ \t]{0,4}:[ \t]{0,4}([^\n]{6,2000})/i;
var PAIR2 = /(?<![A-Za-z])(credentials?|creds|log-?ins?)["'”*_\x60]{0,3}[ \t]{0,4}(?:[:=]|[-–—](?=[ \t]))[ \t]{0,8}\*{0,2}[^\s/|]{1,80}[ \t]{1,4}\/[ \t]{1,4}([^\s|,;]{3,200})/i;
var SHORT_HEAD2 = /(?<![A-Za-z])(?:pw|PW|Pw|Pass|PASS)["'”*_\x60]{0,3}[ \t]{0,4}[:=][ \t]{0,8}\*{0,2}([^\s|,;"']{6,100})/;
var HEAD_LINE2 = /(?:^|\n)[ \t]{0,3}(?:#{1,6}[ \t]{1,4})?(?:[^\n]{0,80}› )?(?:\*{1,2})?(?:(?:admin|user|root|login|default|new|wi-?fi|network|panel|hmi)[ \t]{1,3})?(?:password|passwd|passphrase|passcode|passwort|kennwort)s?(?:\*{1,2})?[ \t]{0,4}#{0,6}[ \t]{0,4}\r?(?=\n)/i;
var LONE_VALUE2 = /(?:[ \t\r]{0,40}\n){0,4}[ \t]{0,8}(?:(?:[-*+]|>)[ \t]{1,4})?(?:\*\*|\x60)?([^\s|\x60]{4,80}?)(?:\*\*|\x60)?[ \t]{0,4}\r?(?=\n|$)/y;
function loneValue2(text2, at) {
  LONE_VALUE2.lastIndex = at;
  const m = LONE_VALUE2.exec(text2);
  if (!m) return null;
  const v = m[1];
  const bare2 = v.replace(/[.,:;!?]+$/, "");
  if (bare2.length < 4 || !notAWord2(bare2) || prose2().has(bare2.toLowerCase()) || BLANK3.test(v) || PLACEHOLDER_VALUE2.test(v) || VARIABLE_NAME2.test(v)) return null;
  const start = at + m[0].lastIndexOf(v);
  return [start, start + bare2.length];
}
var LIST_ITEM3 = /^[ \t]{0,12}(?:[-*+]|\d{1,3}[.)])[ \t]{1,4}/;
var SURE_LAST2 = /(?:pass[ _-]?words?|passwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot de passe|credentials|api[ _-]?keys?|(?:wi-?fi|network)[ _-]keys?|tokens?|secrets)$/i;
var CODE_LAST2 = /(?:(?:access|door|gate|alarm|lock|safe|keypad|key[ -]?pad|entry|security|panel|vault|unlock|override|admin|engineer|supervisor)[ _-](?:codes?|pins?|combinations?)|(?<![A-Za-z])PINs?)$/i;
var bareLabel2 = (s) => s.replace(/\([^)\n]{0,60}\)/g, "").replace(/[*_\x60#]/g, "").replace(/[\s:.]+$/, "").trim();
var PLURAL_FIRST2 = /^(?:passwords|passcodes|passphrases|credentials|api[ _-]?keys|tokens|secrets)(?![a-z])/i;
var SURE_LISTED2 = /^(?:password|passwd|passcode|passphrase|credential|api[ _-]?key|token|secret)[ _-](?:list|table|sheet|register)$/i;
var ABOUT2 = /(?<![a-z])(?:per|overview|polic(?:y|ies)|rules?|guides?|how|why|tips|of an?|and how|rotation|management|reset|history|statistics|usage|limits?|quotas?)(?![a-z])/i;
function isTheLabel2(h) {
  const rest = h.replace(PLURAL_FIRST2, "").replace(/^[ \t]*\d{1,4}(?![\p{L}\p{N}])/u, "").trim();
  if (!rest || /^[-_ ]*(?:list|table|sheet|register)(?:[ \t]+\d{1,4})?$/i.test(rest)) return true;
  const q = /^(?:[-–—:]|(?:for|of)(?![a-z]))[ \t]*(.*)$/i.exec(rest);
  return !!q && !ABOUT2.test(rest) && q[1].split(/[ \t]+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length <= 4;
}
var AMBIGUOUS_AT_AN_END2 = /^(?:secrets|tokens)(?![a-z])|(?:secrets|tokens?)$/i;
var AMBIGUOUS_ALONE2 = /^(?:secrets|tokens?)(?:[ \t]+\d{1,4})?(?:[-_ \t]+(?:list|table|sheet|register)(?:[ \t]+\d{1,4})?)?$/i;
var UNAMBIGUOUS2 = /pass[ _-]?(?:words?|phrases?|codes?)|passwd|passwort|kennwort|contrase(?:ñ|n)a|mot de passe|credentials|api[ _-]?keys?|(?:wi-?fi|network)[ _-]keys?|(?<![A-Za-z])(?:access|auth|refresh|bearer|api)[ _-]?tokens?(?![a-z])/i;
var keyLabel2 = (label) => {
  const h = bareLabel2(label);
  return /(?:api|access|licen[cs]e|encryption|recovery|signing|master|private|secret)[ -]?keys?|tokens?(?![a-z])/i.test(h) && !/pass[ -]?(?:words?|phrases?|codes?)|passwd|pwd|passwort|kennwort|contrase|mot de passe|log[ -]?ins?|credentials|(?<![A-Za-z])PINs?(?![a-z])/i.test(h);
};
function headingLabel2(heading) {
  if (heading.length > 120) return void 0;
  const h = bareLabel2(heading).replace(/^\d{1,3}(?:\.\d{1,3}){0,4}[.)]?[ \t]+/, "");
  const weak = weakLabel2(h);
  if (weak) return "weak";
  if (AMBIGUOUS_AT_AN_END2.test(h) && !UNAMBIGUOUS2.test(h)) return AMBIGUOUS_ALONE2.test(h) ? "sure" : "listed";
  if (SURE_LAST2.test(h) || SURE_LISTED2.test(h) || /pass[ -]?(?:word|code)/i.test(h) && /log-?ins?$/i.test(h) || PLURAL_FIRST2.test(h) && isTheLabel2(h)) return "sure";
  if (CODE_LAST2.test(h)) return "code";
  return PLURAL_FIRST2.test(h) ? "listed" : void 0;
}
var WEAK_WORD2 = /(?:^|(?<![A-Za-z]))(?:credentials?|certificates?|qualifications?)$|^(?:credentials|certificates|qualifications)(?![a-z])(?![ _-]{1,3}(?:policy|policies|rules?|resets?|management|requirements?|expiry|expiration|checks?|rotation|guidance|guides?|guidelines?|procedures?|handling|standards?|training|audits?|reviews?|manager)(?![a-z]))|^(?:credential|certificate|qualification)[ _-](?:list|table|sheet|register)$/i;
var STRONG_BESIDE2 = /pass[ _-]?(?:word|phrase|code)|passwd|pwd|log[ _-]?ins?|(?<![A-Za-z])(?:key|keys|token|tokens|secrets?|api|ssh|vpn|wi-?fi|network|admin|root|database|db|server|system|service accounts?)(?![A-Za-z])/i;
var weakLabel2 = (h) => WEAK_WORD2.test(h) && !STRONG_BESIDE2.test(h);
var COLON_END2 = /:[ \t*_]*\r?$/;
var BOLD_ALONE2 = /^[ \t]{0,3}(?:\*\*|__)([^\n*_]{1,80})(?:\*\*|__)[ \t]*\r?$/;
var boldTitle2 = (line2) => {
  const v = BOLD_ALONE2.exec(line2)?.[1]?.trim();
  return v === void 0 || !/\s/.test(v) && notAWord2(v) ? void 0 : v;
};
var leadInLine2 = (line2) => line2.length <= 160 && COLON_END2.test(line2) || boldTitle2(line2) !== void 0;
function leadLabel2(line2) {
  if (line2.length > 160) return void 0;
  const bold = boldTitle2(line2);
  if (bold !== void 0) return headingLabel2(bold);
  if (!COLON_END2.test(line2)) return void 0;
  const t = bareLabel2(line2.replace(/^[ \t>]{0,8}(?:(?:[-*+]|\d{1,3}[.)])[ \t]{1,4})?/, ""));
  if (!t) return void 0;
  const h = headingLabel2(t);
  if (h && h !== "listed") return h;
  if (codeHead2().test(t)) return "code";
  if (weakLabel2(t)) return "weak";
  if (SURE_HEAD2.test(t)) return "sure";
  return /(?:phone|telephone|mobile)[ -]?numbers?|home address|addresses|dates? of birth|e-?mail addresses/i.test(t) ? "personal" : void 0;
}
var HEADING_LINE2 = /^[ \t]{0,3}(#{1,6})[ \t]/;
var FENCE3 = /^[ \t]{0,3}(?:\x60{3}|~{3})/;
var trimTail2 = (s) => {
  let i = s.length;
  while (i > 0 && " 	\r.;,".includes(s[i - 1])) i--;
  return s.slice(0, i);
};
var bodyOf2 = (line2) => trimTail2(line2.replace(LIST_ITEM3, "").replace(/^[ \t>]+/, ""));
var firstWord2 = (line2) => (/[\p{L}\p{N}]+/u.exec(bodyOf2(line2))?.[0] ?? "").toLowerCase();
var separatorAt2 = (body) => Math.max(body.lastIndexOf(":"), body.lastIndexOf("="), body.lastIndexOf(" - "), body.lastIndexOf(" \u2013 "), body.lastIndexOf(" \u2014 "));
var NAME_SEPARATOR2 = /->|=>|→|:(?!\/\/)|=|\||(?<=[ \t])(?:[-–—]|\/)(?=[ \t])/g;
var QUALIFIER_WORD2 = /^(?:old|new|current|previous|temp|temporary|initial|is|was|now)$/i;
var VALUE_LINK2 = /^(?:\/|\||&|->|=>|→|or|and|new|old|then)$/i;
var SYMBOL2 = /[!@#$%^&*+?]/;
var DIGIT_CODE2 = /[#*]?\d(?:[ -]?\d){2,9}[#*]?(?![\d.,]\d)(?![A-Za-z0-9])/y;
var NOT_SECRET2 = /^[.~]?\/[\w.\/-]*$|^~\/|[-_.]\*$|^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+=/;
var ID_LIKE2 = /^[\w-]+\/[\w.:-]+$/;
var NOTE_DELIMITER2 = /,(?=[ \t]|$)|;| #| \/\/| [-–—] | \/ |->|=>|→|:|=|\|/;
var STRONG_SYMBOL2 = /[!@#$%^&*+=?~{}\\£€§]/;
var JOINED_GROUPS2 = /^[A-Za-z0-9]+(?:[-._:\/][A-Za-z0-9]+)+$/;
var NOT_STRONG2 = /:\/\/|\]\(|^[.~]?\/|^~|^[A-Za-z]:\\|^\\\\|^www\.|^-|^[A-Za-z_][\w.-]*=|^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$|\.(?:txt|md|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|xml|ini|cfg|conf|log|zip|png|jpe?g|exe|dll|sh|py|js|ts|html?)$/i;
function strongSecret2(v) {
  if (v.length < 8 || Number(/[a-z]/.test(v) && /[A-Z]/.test(v)) + Number(/\d/.test(v)) + Number(STRONG_SYMBOL2.test(v)) < 2) return false;
  return !(JOINED_GROUPS2.test(v) || NOT_STRONG2.test(v) || DATE_OR_TIME2.test(v) || BLANK3.test(v) || PLACEHOLDER_VALUE2.test(v) || VARIABLE_NAME2.test(v) || CODE_TEXT2.test(v));
}
function strongPieces2(text2, from) {
  const out = [];
  const token = /[^ \t\r]+/g;
  token.lastIndex = from;
  for (let m = token.exec(text2); m; m = token.exec(text2)) {
    const raw = m[0];
    if (raw.length > 200) continue;
    const value = raw.replace(/^(?:\*\*|__|[\x60"'“‘(\[]|(?:new|old|was|now|spare|backup|pw|password)[:=])+/i, "").replace(/(?:\*\*|__|[\x60"'”’.,;:)\]])+$/, "");
    if (strongSecret2(value)) {
      const start = m.index + raw.indexOf(value);
      out.push({ start, end: start + value.length, value });
    }
  }
  return out;
}
var NAME_MARK3 = new RegExp(NAME_SEPARATOR2.source);
var HARD_MARK2 = /->|=>|→|:(?!\/\/)|=|\|/;
var HOLDS_A_VALUE2 = /[\p{L}\p{N}!@#$%^&+?~]/u;
var blankNotes2 = (s) => s.includes("(") ? s.replace(/\([^()]{0,200}\)/g, (m) => " ".repeat(m.length)) : s;
var PLACEHOLDERS2 = /\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):[^\]\n]{0,120}\]/g;
function valueStart2(body) {
  const open = blankNotes2(body);
  let m = NAME_MARK3.exec(open);
  if (m && /^[-–—/]$/.test(m[0]) && open.slice(0, m.index).split(/[ \t]+/).filter(Boolean).length > 8) m = HARD_MARK2.exec(open);
  return m ? m.index + m[0].length : void 0;
}
function wholeValue2(body, from) {
  let start = from;
  const head = body.slice(0, from);
  for (const mark of ["**", "__"]) if (body.startsWith(mark, start) && head.split(mark).length % 2 === 0) start += 2;
  const out = [];
  let inners = 0;
  const add = (a, b) => {
    const part = body.slice(a, b);
    const value = part.trim();
    if (!HOLDS_A_VALUE2.test(value)) return;
    const at = a + part.indexOf(value);
    out.push({ start: at, end: at + value.length, value });
    const token = /[^ \t\r]+/g;
    for (let m = token.exec(value); m && inners < 64; m = token.exec(value)) {
      if (m[0].length > 200) continue;
      const inner = m[0].replace(/^(?:\*\*|__|[\x60"'“‘(\[])+/, "").replace(/(?:\*\*|__|[\x60"'”’.,;:)\]])+$/, "");
      if (inner.length >= 6 && inner !== value && notAWord2(inner)) {
        const i = at + m.index + m[0].indexOf(inner);
        out.push({ start: i, end: i + inner.length, value: inner });
        inners++;
      }
    }
  };
  let last = start;
  for (const m of body.matchAll(PLACEHOLDERS2)) {
    if (m.index < start) continue;
    add(last, m.index);
    last = m.index + m[0].length;
  }
  add(last, body.length);
  return out;
}
var USER_WORD2 = /^(?:admin|administrator|user|username|root|operator|service|guest|login|superuser|supervisor|engineer|maintenance|sysadmin|dba|manager|technician|pw|pwd|pass|password)$/i;
var UNIT_FIGURE2 = /^[+\-±]?\d+(?:[.,]\d+)?(?:m?bar|psi|k?Pa|MPa|[mk]?V|mA|[mk]?W|Nm|kNm|mm2?|cm|km|kg|Hz|kHz|rpm|ms|min|°C|%|[KMG]bps|[KMG]B)$|^\d{1,3}[AVW]$/i;
var BARE_MARK2 = /^(?:[/|\\&,;:=]+|[-–—]+|->|=>|→)$/;
function pairedPassword2(open, from) {
  const token = /[^ \t\r]+/g;
  token.lastIndex = from;
  const found = [];
  let marked = false;
  for (let m = token.exec(open); m; m = token.exec(open)) {
    if (BARE_MARK2.test(m[0])) {
      if (found.length) marked = true;
      continue;
    }
    if (found.length === 6 || m[0].length > 200) return void 0;
    if (found.length && /[,:=/|]$/.test(open.slice(0, found[found.length - 1].end + 1))) marked = true;
    const value = m[0].replace(/^(?:\*\*|__|[\x60"'“‘(\[])+/, "").replace(/(?:\*\*|__|[\x60"'”’.,;:)\]])+$/, "");
    const start = m.index + m[0].indexOf(value);
    if (value) found.push({ value, start, end: start + value.length });
  }
  const last = found[found.length - 1];
  if (found.length < 2 || !last) return void 0;
  const before = found.slice(0, -1).map((f) => f.value);
  if (!(before.every((w) => USER_WORD2.test(w)) || before.length === 1 && marked && new RegExp("^\\p{L}+$", "u").test(before[0]))) return void 0;
  const v = last.value;
  if (v.length < 4 || !notAWord2(v) || v.includes("://") || UNIT_FIGURE2.test(v) || DATE_OR_TIME2.test(v) || NOT_SECRET2.test(v) || BLANK3.test(v) || PLACEHOLDER_VALUE2.test(v) || VARIABLE_NAME2.test(v) || CODE_TEXT2.test(v)) return void 0;
  return last;
}
function valuePieces2(body, code, read2) {
  const text2 = body.length > 400 ? body.slice(0, 400) : body;
  const open = text2.includes("(") ? text2.replace(/\([^()]{0,200}\)/g, (m) => " ".repeat(m.length)) : text2;
  const seps = [];
  for (const m of open.matchAll(NAME_SEPARATOR2)) {
    seps.push({ at: m.index, end: m.index + m[0].length, mark: m[0] });
    if (seps.length >= 8) break;
  }
  const token = /[^ \t\r]+/g;
  const at = (from) => {
    token.lastIndex = from;
    let m = token.exec(text2);
    for (let i = 0; i < 2 && m && QUALIFIER_WORD2.test(m[0]); i++) m = token.exec(text2);
    if (!m) return void 0;
    const raw = m[0];
    const value = raw.replace(/^(?:\*\*|__|[\x60"'“‘(])+/, "").replace(/(?:\*\*|__|[\x60"'”’.,;:)])+$/, "");
    const start = m.index + raw.indexOf(value);
    if (code) {
      DIGIT_CODE2.lastIndex = start;
      const d = DIGIT_CODE2.exec(text2);
      return d ? { start, end: start + d[0].length, value: d[0] } : void 0;
    }
    if (value.length < 4 || value.includes("://") || value.includes("`") || /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+(?:\(|$)|\(\)/.test(value) || CODE_TEXT2.test(value) || NOT_SECRET2.test(value)) return void 0;
    if (DATE_OR_TIME2.test(value) || BLANK3.test(value) || PLACEHOLDER_VALUE2.test(value) || VARIABLE_NAME2.test(value) || prose2().has(value.toLowerCase()) || !notAWord2(value)) return void 0;
    return { start, end: start + value.length, value };
  };
  const words = (from, to) => open.slice(from, to).split(/[ \t]+/).filter(Boolean).length;
  const out = [];
  let first = at(0);
  const name2 = seps[0];
  if (first && !code) {
    const alone = !name2 && !text2.slice(first.end).replace(/[\x60"'”’*_.,;:)\]]+/g, "").trim();
    const shaped = SYMBOL2.test(first.value) || !(name2 && !/^[-–—/]$/.test(name2.mark)) && (/\d/.test(first.value) || !name2 && text2.slice(first.end).split(/[ \t]+/).filter(Boolean).length <= 3);
    if (!alone && !(shaped && !ID_LIKE2.test(first.value) && (!name2 || /^[-–—/]$/.test(name2.mark) || SYMBOL2.test(first.value)) && open.slice(first.end).split(NOTE_DELIMITER2, 1)[0].trim().split(/[ \t]+/).filter(Boolean).length <= 3)) first = void 0;
  } else if (first && name2 && !/^[-–—/]$/.test(name2.mark)) first = void 0;
  if (first) out.push(first);
  if (!(first && SYMBOL2.test(first.value)) || name2 && !/^[-–—/]$/.test(name2.mark)) {
    if (name2 && words(0, name2.at) <= 8 && !VARIABLE_NAME2.test(text2.slice(0, name2.at).trim()) && (name2.mark !== "/" || USER_LIKE2.test(text2.slice(0, name2.at)))) {
      const v = at(name2.end);
      if (v && !out.some((o) => o.start === v.start)) out.push(v);
    }
  }
  const free = (p) => !out.some((o) => p.start < o.end && p.end > o.start);
  if ((read2 || !out.length) && body.length <= 160 && !body.includes("://")) {
    const cut2 = Math.max(body.lastIndexOf(":"), body.lastIndexOf("="), body.lastIndexOf(" - "), body.lastIndexOf(" \u2013 "), body.lastIndexOf(" \u2014 "));
    if (cut2 >= 0) {
      const tail3 = body.slice(cut2 + 1).replace(/^[ \t\-–—]+/, "");
      if (!/\s/.test(tail3)) {
        const v = at(body.length - tail3.length);
        if (v && free(v)) out.push(v);
      }
    }
  }
  if (read2 && name2 && /^[-–—/]$/.test(name2.mark)) {
    const own = seps.find((x) => !/^[-–—/]$/.test(x.mark));
    if (own && words(name2.end, own.at) <= 8) {
      const v = at(own.end);
      if (v && free(v)) out.push(v);
    }
  }
  for (let i = 0; i < 4 && out.length; i++) {
    token.lastIndex = out[out.length - 1].end;
    let link = token.exec(text2);
    if (link && !VALUE_LINK2.test(link[0])) link = token.exec(text2);
    if (!link || !VALUE_LINK2.test(link[0])) break;
    const v = at(link.index + link[0].length);
    if (!v || !free(v)) break;
    out.push(v);
  }
  if (read2 && !code && (name2 || read2 === "cell")) {
    const p = pairedPassword2(open, read2 === "cell" && !name2 ? 0 : name2.end);
    if (p && free(p)) out.push(p);
  }
  if (read2 && !code && (name2 || read2 === "cell")) {
    for (const p of strongPieces2(body, read2 === "cell" ? 0 : name2.end)) if (free(p)) out.push(p);
  }
  return out;
}
var isEntry2 = (body) => {
  const at = separatorAt2(body);
  return at > 0 && /^[^\s]+$/.test(body.slice(at + 1).replace(/^[ \t\-–—]+/, "")) || valuePieces2(body, false).length > 0 || valuePieces2(body, true).length > 0;
};
var nameWords2 = (body) => body.split(/->|=>|→|:|=|\||[ \t][-–—/][ \t]/, 1)[0].trim().split(/[ \t]+/).length;
var isProse2 = (line2, body) => {
  const words = body.split(/\s+/).length;
  return words >= 8 && !body.includes(":") || words >= 3 && /[.?!]["'”’)\]*_]{0,3}$/.test(line2.trimEnd());
};
function groupedList2(b, next) {
  if (!next.trim()) return false;
  if (leadInLine2(next)) return leadLabel2(next) === void 0;
  const item = LIST_ITEM3.test(next);
  const body = bodyOf2(next);
  if (b.list === void 0) return item || isEntry2(body);
  return item === b.list && isEntry2(body) && (b.named ? separatorAt2(body) > 0 && (firstWord2(next) === b.first || nameWords2(body) === b.words) : separatorAt2(body) <= 0 || valuePieces2(body, false)[0]?.start === 0);
}
function endsBlock2(b, line2, next) {
  if (!line2.trim()) {
    b.blank = true;
    return false;
  }
  const h = HEADING_LINE2.exec(line2);
  if (h) {
    if (b.level === 0 || h[1].length <= b.level) return true;
    delete b.list;
    delete b.named;
    delete b.first;
    b.blank = false;
    return false;
  }
  if (FENCE3.test(line2)) return true;
  if (line2.trimStart().startsWith("|")) {
    if (b.level === 0) {
      if (b.list !== void 0) return true;
      b.table = true;
    }
    return false;
  }
  const item = LIST_ITEM3.test(line2);
  const word2 = firstWord2(line2);
  if (leadInLine2(line2)) {
    if (boldTitle2(line2) === void 0 && (item && b.list !== false || word2 !== "" && (word2 === b.first || word2 === firstWord2(next())))) {
      b.blank = false;
      return false;
    }
    if (leadLabel2(line2) === void 0 && groupedList2(b, next())) {
      b.blank = false;
      return false;
    }
    return true;
  }
  const body = bodyOf2(line2);
  if (b.level === 0) {
    if (b.table) return true;
    if (!(item && b.list !== false) && !isEntry2(body) && isProse2(line2, body)) {
      const named = !b.blank && separatorAt2(body) > 0;
      if (named && b.list === false && b.named && (word2 === b.first || nameWords2(body) === b.words)) {
        b.first = word2;
        return false;
      }
      if (b.list !== void 0) return true;
      b.intro = (b.intro ?? 0) + 1;
      return b.intro > 2 && !(named && nameWords2(body) <= 4);
    }
    if (b.list === true && !item && !/^[ \t]{2,}\S/.test(line2)) return true;
    if (b.list === false && b.blank && !(separatorAt2(body) > 0 || !b.named && !/\s/.test(body))) return true;
  }
  if (item || separatorAt2(body) > 0 || !/\s/.test(body) || isEntry2(body)) {
    if (b.list === void 0) {
      b.list = item;
      b.named = separatorAt2(body) > 0;
    }
    b.first = word2;
    if (separatorAt2(body) > 0) b.words = nameWords2(body);
  }
  b.blank = false;
  return false;
}
var DATE_OR_TIME2 = /^(?:\d{1,4}([./-])\d{1,2}\1\d{1,4}|\d{1,2}:\d{2}(?::\d{2})?)$/;
function lineReader2(text2, code, push, sure = false) {
  let found = 0;
  let declared = false;
  const take = (body, from, what = "line") => {
    const pieces = valuePieces2(body, code, what);
    const part = !sure ? void 0 : what === "cell" ? 0 : valueStart2(body);
    if (part !== void 0) pieces.push(...wholeValue2(body, part));
    else if (sure) {
      const p = pairedPassword2(blankNotes2(body), 0);
      if (p) pieces.push(p);
    }
    for (const p of pieces) {
      push(from + p.start, from + p.end, !sure && USER_LIKE2.test(body.slice(0, p.start)));
      found++;
    }
  };
  const read2 = (line2, lineAt2, after5) => {
    if (!line2.trim() || HEADING_LINE2.test(line2) || SETEXT_UNDER2.test(line2)) return;
    if (line2.trimStart().startsWith("|")) {
      if (SEPARATOR_LINE2.test(line2)) return;
      const cells = cellsOfLine2(line2);
      const nl = text2.indexOf("\n", after5);
      if (SEPARATOR_LINE2.test(text2.slice(after5, nl < 0 ? text2.length : nl))) {
        declared = cells.some((c) => headerClass2(normalizeHeader2(c.text))?.class === "secret");
        return;
      }
      if (!declared) {
        for (let k = 1; k < cells.length; k++) if (sure || !notAValue2(cells[k].text, normalizeHeader2(cells[0].text))) take(cells[k].text, lineAt2 + cells[k].start, "cell");
      }
      return;
    }
    if (leadInLine2(line2)) return;
    const mark = LIST_ITEM3.exec(line2)?.[0] ?? /^[ \t]{0,12}(?:>[ \t]{0,4})?/.exec(line2)[0];
    take(trimTail2(line2.slice(mark.length)), lineAt2 + mark.length);
  };
  return { read: read2, found: () => found };
}
var USER_LIKE2 = /(?<![A-Za-z])(?:admin|administrator|user\d{0,3}|username|root|operator|service|guest|login|superuser|supervisor|engineer|maintenance|sysadmin|dba|manager|technician|hmi|plc|panel|server|router|switch|database|db|vpn|wi-?fi|account)(?![A-Za-z])/i;
var SETEXT_UNDER2 = /^[ \t]{0,3}(?:={3,}|-{3,})[ \t]*\r?$/;
var setextDepth2 = (line2, under) => SETEXT_UNDER2.test(under) && line2.trim() && !LIST_ITEM3.test(line2) && !/^[ \t]*[#|>]/.test(line2) && !SETEXT_UNDER2.test(line2) ? under.includes("=") ? 1 : 2 : 0;
function underLabel2(text2, from, code, level, push, sure) {
  let at = from;
  const block = { level };
  const lines = lineReader2(text2, code, push, sure);
  const next = () => /[^\n]*\S[^\n]*/.exec(text2.slice(at, at + 400))?.[0] ?? "";
  while (at < text2.length) {
    const nl = text2.indexOf("\n", at);
    const stop = nl < 0 ? text2.length : nl;
    const line2 = text2.slice(at, stop);
    const lineAt2 = at;
    at = stop + 1;
    const depth = setextDepth2(line2, lineAfter2(text2, at));
    if (depth && (level === 0 || depth <= level)) {
      at = lineAt2;
      break;
    }
    if (endsBlock2(block, line2, next)) {
      at = lineAt2;
      break;
    }
    lines.read(line2, lineAt2, at);
  }
  return { found: lines.found(), to: at };
}
var lineAfter2 = (text2, at) => {
  const nl = text2.indexOf("\n", at);
  return text2.slice(at, nl < 0 ? Math.min(text2.length, at + 200) : nl);
};
function inReach2(text2, from, code, level, push) {
  let at = from;
  const lines = lineReader2(text2, code, push);
  while (at < text2.length) {
    const nl = text2.indexOf("\n", at);
    const stop = nl < 0 ? text2.length : nl;
    const line2 = text2.slice(at, stop);
    const h = HEADING_LINE2.exec(line2);
    const depth = h ? h[1].length : setextDepth2(line2, lineAfter2(text2, stop + 1));
    if (depth && (level === 0 || depth <= level)) break;
    lines.read(line2, at, stop + 1);
    at = stop + 1;
  }
  return at;
}
var SEPARATOR_LINE2 = /^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t\r]*$/;
function walker2(text2, push) {
  const done = {};
  const reached = {};
  return (from, kind, level = 0) => {
    const w = done[kind] ??= { from: 0, to: 0, found: 0 };
    if (from >= w.from && from < w.to) return w.found;
    const code = kind === "code";
    const u = underLabel2(text2, from, code, level, (start2, end2, user) => push(start2, end2, kind === "weak" ? user ? "sure" : "listed" : kind === "keys" ? "sure" : kind), kind === "sure");
    done[kind] = { from, to: u.to, found: u.found };
    const r = reached[kind] ??= { from: 0, to: 0 };
    const covered = u.to >= r.from && u.to < r.to;
    const start = covered ? r.to : u.to;
    const end = inReach2(text2, start, code, level, (a, b) => push(a, b, "listed"));
    reached[kind] = { from: covered ? r.from : start, to: end };
    return u.found;
  };
}
var notAWord2 = (v) => /\d|[!@#$%^&*+=?~<>{}[\]\\]/.test(v) || /.[A-Z]/.test(v) && /[a-z]/.test(v);
function listValues2(text2, at, kind, under) {
  const first = text2.lastIndexOf("\n", at - 1) + 1;
  const isList = LIST_ITEM3.test(text2.slice(first, at));
  return under(first, kind) > 0 || isList;
}
var SETEXT_HEADING2 = /^([^\n]{1,120})\r?\n([ \t]{0,3}(?:={3,}|-{3,})[ \t]*)\r?$/m;
var LABEL_LINE2 = /^(?:[^\n]{0,158}:[ \t*_]{0,6}|[ \t]{0,3}#{1,6}[ \t][^\n]{0,120}|[ \t]{0,3}(?:\*\*|__)[^\n*_]{1,80}(?:\*\*|__)[ \t]*)\r?$/m;
var SPACED2 = /[ \t]{1,4}(?![[(<{$-])([^\s|,;"'\x60]{6,100})/y;
var cellLabel2 = (cell) => {
  const d = headerClass2(normalizeHeader2(cell));
  return d?.class === "secret" ? { kind: d.kind, rule: d.rule } : void 0;
};
function secretRows2(text2, out) {
  let at = 0;
  for (const line2 of text2.split("\n")) {
    const lineAt2 = at;
    at += line2.length + 1;
    const t = line2.trim();
    if (!t.startsWith("|") || !t.endsWith("|")) continue;
    const cells = cellsOfLine2(line2);
    if (cells.length < 2) continue;
    const d = cellLabel2(cells[0].text);
    if (!d) continue;
    if (cells.slice(1).every((c) => !/\d/.test(c.text) && /^[A-Z][a-z]+(?: [a-z]+){0,3}$/.test(c.text))) continue;
    for (let k = 1; k < cells.length; k++) {
      const v = cells[k];
      if (!v.text || v.text.length < 3 || prose2().has(v.text.toLowerCase()) || notAValue2(v.text, normalizeHeader2(cells[0].text)) || /^\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):|^[-:]+$|\s\w+\s\w+/.test(v.text)) continue;
      if (k > 1 && (/\s/.test(v.text) || !notAWord2(v.text) || DATE_OR_TIME2.test(v.text))) continue;
      out.push({ class: "secret", ...d, start: lineAt2 + v.start, end: lineAt2 + v.end });
    }
  }
}
function cellsOfLine2(line2) {
  const cells = [];
  let from = 0;
  let first = true;
  for (let i = 0; i <= line2.length; i++) {
    if (i < line2.length && (line2[i] !== "|" || line2[i - 1] === "\\")) continue;
    const raw = line2.slice(from, i);
    const lead = raw.length - raw.trimStart().length;
    const text2 = raw.trim();
    const edge = first && !text2 || i === line2.length && !text2;
    if (!edge) cells.push({ text: text2, start: from + lead, end: from + lead + text2.length });
    first = false;
    from = i + 1;
  }
  return cells;
}
var kindOfHead2 = (head) => /wi-?fi|network|wpa|wlan/i.test(head) ? "wifi-key" : /private/i.test(head) ? "private-key" : /key|token|secret/i.test(head) ? "api-key" : "password";
function labelled2(text2, out) {
  const push = (kind, rule, start, end) => {
    out.push({ class: "secret", kind, rule, start, end });
  };
  const under = walker2(text2, (start, end, found) => found === "listed" ? push("listed", "secret.listed", start, end) : push(found === "code" ? "access-code" : "password", found === "code" ? "secret.code" : "secret.labelled", start, end));
  each2(SURE_HEAD2, text2, (m) => {
    const head = m[1];
    const headEnd = m.index + m[0].length;
    if (/(?:«|\{\{|\$\{)[ \t]?$/.test(text2.slice(Math.max(0, m.index - 3), m.index))) return;
    const { at, separator, nextLine } = afterLabel2(text2, headEnd);
    if (separator === ";" && !/pass|pwd/i.test(head)) return;
    if (separator && nextLine && /^credentials?$/i.test(head) && leadLabel2(text2.slice(text2.lastIndexOf("\n", m.index) + 1, text2.indexOf("\n", headEnd) < 0 ? text2.length : text2.indexOf("\n", headEnd))) === "weak") {
      listValues2(text2, at, "weak", under);
      return;
    }
    if (separator && nextLine && listValues2(text2, at, keyLabel2(text2.slice(text2.lastIndexOf("\n", m.index) + 1, headEnd)) ? "keys" : "sure", under)) return;
    if (separator) {
      let from = at;
      if (/(?:user(?:name)?|login)[ \t]{0,2}\/[ \t]{0,2}$/i.test(text2.slice(Math.max(0, m.index - 16), m.index))) {
        const pair = /[^\s/|]{1,80}[ \t]{0,4}\/[ \t]{0,4}/y;
        pair.lastIndex = at;
        if (pair.exec(text2)) from = pair.lastIndex;
      }
      const span = sureValue2(text2, from, separator, head, nextLine);
      if (span) {
        push(kindOfHead2(head), "secret.labelled", span[0], span[1]);
        const rest = /[^\n]{0,400}?(?=\n| \||$)|[^\n]{0,400}/y;
        rest.lastIndex = span[1];
        const more = rest.exec(text2)[0];
        for (const p of strongPieces2(more, /^[^ \t\r]*/.exec(more)[0].length)) push(kindOfHead2(head), "secret.labelled", span[1] + p.start, span[1] + p.end);
      }
    } else if (/pass/i.test(head)) {
      SPACED2.lastIndex = headEnd;
      const s = SPACED2.exec(text2);
      if (!s) return;
      const v = s[1].replace(/[.:)\]}>”’*!?]+$/, "");
      const start = headEnd + s[0].length - s[1].length;
      if (v.length >= 6 && (/[A-Za-z]/.test(v) && /[\d!@#$%^&*+=~]/.test(v) || /[a-z][A-Z]/.test(v)) && !/^\d+-?(?:day|digit|char|bit)/i.test(v) && !PLACEHOLDER_VALUE2.test(v)) push("password", "secret.labelled", start, start + v.length);
    }
  });
  const has = (re) => re.test(text2);
  const passWord = has(/pass/i);
  const codeWord = has(/code|combination|combo|pins?(?![a-z])/i);
  if (passWord) each2(PASS_CODE2, text2, (m) => {
    const { at } = afterLabel2(text2, m.index + m[0].length);
    CODE_VALUE2.lastIndex = at;
    const v = CODE_VALUE2.exec(text2);
    if (v) push("password", "secret.labelled", at + v[0].length - v[1].length, at + v[0].length);
  });
  for (const [kind, head, value, needs] of [...codeWord ? [["access-code", codeHead2(), CODE_VALUE2, false]] : [], ...has(/pin(?![a-z])/i) ? [["pin", PIN_HEAD2, PIN_VALUE2, true]] : []]) each2(head, text2, (m) => {
    const { at, separator, nextLine } = afterLabel2(text2, m.index + m[0].length);
    if (needs && separator !== "is" && separator !== ":" && separator !== "=") return;
    if (separator && nextLine && listValues2(text2, at, "code", under)) return;
    value.lastIndex = at;
    const v = value.exec(text2);
    if (!v) return;
    const end = at + v[0].length;
    push(kind, "secret.code", end - v[1].length, end);
  });
  if (has(/code/i) && has(/enter|typ|key|punch/i)) each2(enterCode2(), text2, (m) => {
    const [start, end] = groupSpan2(m);
    push("access-code", "secret.code", start, end);
  });
  if (has(/[:=]/)) each2(COLON_CODE2, text2, (m) => {
    const { at, separator, nextLine } = afterLabel2(text2, m.index + m[0].length);
    if (separator !== ":" && separator !== "=") return;
    if (nextLine) return;
    CODE_VALUE2.lastIndex = at;
    const v = CODE_VALUE2.exec(text2);
    if (v) push("access-code", "secret.code", at + v[0].length - v[1].length, at + v[0].length);
  });
  if (codeWord && has(/\d{3}/)) each2(codeFirst2(), text2, (m) => push("access-code", "secret.code", m.index, m.index + m[1].length));
  if (passWord) each2(VALUE_FIRST2, text2, (m) => {
    const v = m[1];
    if (/[A-Za-z]/.test(v) && /[\d!@#$%^&*+=~]/.test(v) && !BLANK3.test(v) && !PLACEHOLDER_VALUE2.test(v)) push("password", "secret.labelled", m.index, m.index + v.length);
  });
  if (passWord || has(/kennwort/i)) each2(HEAD_LINE2, text2, (m) => {
    const span = loneValue2(text2, m.index + m[0].length + 1);
    if (span) push("password", "secret.labelled", span[0], span[1]);
  });
  if (has(/cred|log-?in/i)) each2(PAIR2, text2, (m) => {
    if (/^[\x60[]/.test(m[2])) return;
    const v = m[2].replace(/[.:)\]"'*\x60]+$/, "");
    if (!strongShape2(v) && !/^(?:credentials?|creds)$/i.test(m[1])) return;
    if (prose2().has(v.toLowerCase()) || BLANK3.test(v) || PLACEHOLDER_VALUE2.test(v)) return;
    const start = m.index + m[0].length - m[2].length;
    push("password", "secret.labelled", start, start + v.length);
  });
  if (passWord || has(/pw/i)) each2(SHORT_HEAD2, text2, (m) => {
    const v = m[1].replace(/[.:)\]*\x60]+$/, "");
    if (v.length < 6 || !/[A-Za-z]/.test(v) || !/[\d!@#$%^&*+=~]/.test(v) || BLANK3.test(v) || PLACEHOLDER_VALUE2.test(v)) return;
    const start = m.index + m[0].length - m[1].length;
    push("password", "secret.labelled", start, start + v.length);
  });
  if (has(/SECRET|PASSWORD|PASSWD|TOKEN|_KEY/)) each2(ENV_NAME3, text2, (m) => {
    const name2 = m[1];
    const v = m[2].replace(/[.)\]}>]+$/, "");
    if (BLANK3.test(v) || PLACEHOLDER_VALUE2.test(v) || VARIABLE_NAME2.test(v) || CODE_TEXT2.test(v) || prose2().has(v.toLowerCase())) return;
    if (!(/PASSWORD|PASSWD/.test(name2) || /[A-Za-z]/.test(v) && (strongShape2(v) || v.length >= 16))) return;
    const start = m.index + m[0].length - m[2].length;
    push("password", "secret.labelled", start, start + v.length);
  });
  if (has(/cookie/i)) each2(COOKIE2, text2, (m) => {
    const whole = m[1];
    const base = m.index + m[0].length - whole.length;
    const pair = /([A-Za-z0-9_.-]{1,60})=([^;\s"']{6,})/g;
    for (let p = pair.exec(whole); p; p = pair.exec(whole)) if (!/^(?:path|domain|expires|max-age|samesite)$/i.test(p[1]) && !BLANK3.test(p[2]) && !PLACEHOLDER_VALUE2.test(p[2])) push("token", "secret.auth-header", base + p.index + p[1].length + 1, base + p.index + p[0].length);
  });
  const commands = [[MARKUP2, has(/<\//)], [OPTION2, has(/--/)], [MYSQL_P2, has(/mysql/)], [CURL_U2, has(/curl/)], [SSHPASS2, has(/sshpass|docker/)], [NET_USE_BEFORE2, has(/\/user:/i)], [NET_USE_AFTER2, has(/\/user:/i)]];
  for (const [re, may] of commands) if (may) each2(re, text2, (m) => {
    const group = re === MARKUP2 ? 2 : 1;
    const v = m[group].replace(/[.,:)\]]+$/, "");
    if (BLANK3.test(v) || PLACEHOLDER_VALUE2.test(v) || CODE_TEXT2.test(v) || prose2().has(v.toLowerCase())) return;
    const start = re === MARKUP2 ? m.index + m[0].lastIndexOf("</") - m[group].length : re === NET_USE_BEFORE2 ? m.index + m[0].lastIndexOf(m[group]) : m.index + m[0].length - m[group].length;
    push("password", "secret.labelled", start, start + v.length);
  });
  if (has(/pass|pwd|secret|token|cred|key|code|pin|combination|kennwort|contrase|clave|certif|qualif/i)) each2(LABEL_LINE2, text2, (m) => {
    const line2 = m[0].replace(/\r$/, "");
    const heading = /^[ \t]{0,3}#{1,6}[ \t]+/.exec(line2);
    const tier = heading ? headingLabel2(line2.slice(heading[0].length).replace(/[ \t#]+$/, "")) : leadLabel2(line2);
    if (tier === "sure" || tier === "code" || tier === "weak" || tier === "listed") under(m.index + m[0].length + 1, tier === "sure" && keyLabel2(heading ? line2.slice(heading[0].length) : line2) ? "keys" : tier, heading ? heading[0].trim().length : 0);
  });
  if (has(/^[ \t]{0,3}(?:={3,}|-{3,})[ \t]*\r?$/m)) each2(SETEXT_HEADING2, text2, (m) => {
    const depth = setextDepth2(m[1], m[2]);
    const tier = depth ? headingLabel2(m[1].trim()) : void 0;
    if (tier) under(m.index + m[0].length + 1, tier === "sure" && keyLabel2(m[1].trim()) ? "keys" : tier, depth);
  });
  secretRows2(text2, out);
}
var personalHeaders2 = lazy2(() => new Map(Object.entries({
  "ssn": "us-ssn",
  "social security number": "us-ssn",
  "passport number": "passport",
  "passport no": "passport",
  "national insurance number": "national-id",
  "national id": "national-id",
  "date of birth": "date-of-birth",
  "dob": "date-of-birth",
  "birth date": "date-of-birth",
  "birthday": "date-of-birth",
  "address": "home-address",
  "home address": "home-address",
  "phone": "phone",
  "phone number": "phone",
  "telephone": "phone",
  "tel": "phone",
  "contact number": "phone",
  "cell phone": "phone",
  "mobile": "phone",
  "mobile number": "phone",
  "home phone": "phone",
  "email": "email",
  "e-mail": "email",
  "personal email": "email",
  "private email": "email"
})));
var SURE_HEADER2 = /(?:pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|secret|token|api[ _-]?keys?|private[ _-]?keys?|secret(?:[ _-]?access)?[ _-]?keys?|(?:network|wi-?fi|wpa2?|wlan)[ _-]keys?|credentials?)$/;
var codeHeader2 = lazy2(() => new RegExp(String.raw`(?:^|[ _-])${ACCESS_WORD2}[ _-](?:key[ -]?code|code|combination|combo|pin)s?$`));
function headerClass2(header) {
  if (!header || header.length > 120) return void 0;
  const personal3 = personalHeaders2().get(header);
  if (personal3) return { class: "personal", kind: personal3, rule: "structure.column" };
  if (header === "combination" || header === "safe combination") return { class: "secret", kind: "combination", rule: "structure.column" };
  const parts = header.split("/").map((x) => x.trim()).filter(Boolean);
  const sure = parts.find((x) => SURE_HEADER2.test(x));
  if (sure) return { class: "secret", kind: kindOfHead2(sure), rule: "structure.column" };
  if (parts.some((x) => x === "pin" || x === "pin code" || x === "pin number")) return { class: "secret", kind: "pin", rule: "secret.code" };
  if (parts.some((x) => codeHeader2().test(x))) return { class: "secret", kind: "access-code", rule: "secret.code" };
  return void 0;
}
function notAValue2(cell, header) {
  if (PLACEHOLDER_VALUE2.test(cell) || /^[`"']?(?:\{\{|\$[({]|<)/.test(cell) || VARIABLE_NAME2.test(cell) || /^`?[.~]?\/[\w.\/-]*`?$|^`\.[\w.\/-]+\/`$/.test(cell)) return true;
  return /[a-z0-9]_[a-z0-9]/.test(header) && (/\S\s+\S/.test(cell) || cell.length < 16 && !/[\d!@#$%^&*+=]/.test(cell));
}
var normalizeHeader2 = (h) => h.length > 200 ? "" : h.replace(/\\\|/g, "|").replace(/[*_\x60](?![A-Za-z0-9])|(?<![A-Za-z0-9])[*_\x60]/g, "").replace(/\([^)]*\)\s*$/, "").replace(/[:.\s]+$/, "").replace(/\s+/g, " ").trim().toLowerCase();
function luhnOk2(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}
var CARD_PREFIX2 = /^(?:4(?:\d{12}|\d{15}|\d{18})|(?:5[1-5]\d{14})|(?:2(?:22[1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)\d{12})|3[47]\d{13}|3(?:0[0-5]|[68]\d)\d{11}|6(?:011|5\d\d)\d{12})$/;
var CARD2 = /(?<![A-Za-z0-9_])(?<![\d][.,])(?<!\.)(\d{13,19}|\d{4}([ -])\d{4}\2\d{4}\2\d{1,4}(?:\2\d{3})?|3[47]\d{2}([ -])\d{6}\3\d{5})(?![A-Za-z0-9_])(?![.,]\d)/;
var CARD_LABEL2 = /(?<![A-Za-z0-9_])(?:(?:credit|debit|payment|bank|company|corporate|purchasing|fuel|charge|prepaid)[ -]?cards?|visa|master[ -]?cards?|amex|american express|card[ -]?holder|(?<!(?:job|work|task|circuit|route|time)[ -])card[ -]?(?:number|no\.?)|PAN(?=[ \t"'*_\x60]{0,4}[:=|])|(?:refund(?:ed|s)?|paid|pay(?:ment)?s?|charged?|billed)(?![a-z])[^.\n|]{0,20}?(?<![a-z])(?:to|by|with|on|from) (?:the |a |your |my |our )?card)(?![A-Za-z0-9_])/i;
var NOT_A_CARD2 = /(?<![A-Za-z0-9])(?:serial|s\/n|lot|batch|part)(?![A-Za-z0-9])/i;
var cardHeaders2 = lazy2(() => /* @__PURE__ */ new Set(["card no", "card number", "credit card", "credit card no", "credit card number", "debit card", "debit card no", "debit card number", "payment card", "payment card number", "bank card", "bank card number", "visa", "mastercard", "amex", "american express", "pan"]));
function after2(list3, at) {
  let lo = 0;
  let hi = list3.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (list3[mid] > at) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
function cardLabels2(text2) {
  const labels = [];
  const others = [];
  const lines = [0];
  each2(CARD_LABEL2, text2, (m) => labels.push(m.index + m[0].length));
  each2(NOT_A_CARD2, text2, (m) => others.push(m.index));
  for (let i = text2.indexOf("\n"); i >= 0; i = text2.indexOf("\n", i + 1)) lines.push(i + 1);
  const rows = /* @__PURE__ */ new Map();
  return (at) => {
    const end = labels[after2(labels, at) - 1];
    if (end === void 0) return false;
    const line2 = lines[after2(lines, at) - 1];
    if (end <= line2) return false;
    let row2 = rows.get(line2);
    if (row2 === void 0) {
      let i = line2;
      while (text2[i] === " " || text2[i] === "	") i++;
      rows.set(line2, row2 = text2[i] === "|");
    }
    if (!row2 && at - end > 40) return false;
    const other = others[after2(others, end - 1)];
    return other === void 0 || other >= at;
  };
}
var IBAN_LENGTH2 = { AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SE: 24, SI: 19, SK: 24, SM: 27, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20 };
function ibanOk2(compact) {
  if (IBAN_LENGTH2[compact.slice(0, 2)] !== compact.length) return false;
  let rem = 0;
  for (const ch of compact.slice(4) + compact.slice(0, 4)) {
    const v = parseInt(ch, 36);
    if (Number.isNaN(v)) return false;
    rem = (v > 9 ? rem * 100 + v : rem * 10 + v) % 97;
  }
  return rem === 1;
}
var IBAN2 = /(?<![A-Za-z0-9_])[A-Z]{2}\d{2}(?: ?[A-Z0-9]){10,30}/;
var SSN2 = /(?<![A-Za-z0-9-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![A-Za-z0-9-]|\.\d)/;
var SSN_LABEL2 = /(?:\bSSN\b|\bS\.S\.N\.?|social[ -]security|\bsoc\.? sec\.?|taxpayer (?:id|identification)|\bITIN\b)/i;
var GOV_ID2 = /(?<![A-Za-z])(?:(passport)|(?:national (?:insurance|identity|id)(?: card)?|NI (?=number|no\b)|driver'?s? licen[cs]e|driving licen[cs]e))(?:[ \t]{0,3}(?:number|no\.?|#|id))?["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*:?|:|=|#|(?<=(?:number|no\.|#)[ \t]{0,4}))[ \t]{0,8}\*{0,2}((?=(?:[A-Z ]{0,6}\d){4})[A-Z0-9](?:[A-Z0-9 -]{4,18})[A-Z0-9])(?![A-Za-z0-9])/i;
var EMAIL2 = /(?<![A-Za-z0-9._%+/:-])[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.){1,6}(?!(?:png|jpe?g|gif|svg|webp|bmp|ico)(?![A-Za-z]))[A-Za-z]{2,24}(?![A-Za-z0-9-])(?!:[A-Za-z0-9_~.])/;
var MAILTO2 = /\bmailto:([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24})/i;
var PHONE_LABELLED2 = /(?<![A-Za-z])(?:(?:tel(?:ephone)?|phone|mobile|fax|whatsapp|cell ?phone)\b\.?(?:[ \t]{0,3}(?:number|no\.?|#))?["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*)?[:=]?|(?:home|cell)\b(?:[ \t]{0,3}(?:number|no\.?))?["'”*_\x60]{0,3}[ \t]{0,2}[:=])[ \t]{0,8}\*{0,2}((?:\+[ \t]?)?(?:\(\d{1,5}\)|\d)(?:[ .\-/]{0,2}(?:\(\d{1,5}\)|\d)){5,16})(?![A-Za-z0-9])/i;
var PHONE_INTL2 = /(?<![A-Za-z0-9_.+±/=-])\+(?:[1-9]\d{0,2}(?:[ .-]|(?=\())(?:\(\d{1,4}\)[ .-]?)?\d(?:[ .-]?\d){3,13}|[1-9]\d{7,14})(?![A-Za-z0-9]|[.,]\d)/;
var UNIT2 = /^[ \t]*(?:%|°|(?:kg|mm|cm|µm|Nm|kN|kW|MW|rpm|Hz|kHz|bar|mbar|psi|Pa|kPa|MPa|GPa|ms|ppm|ml|mA|kV|mV|counts?|pulses?|steps?|units?|m|t|g|s|l|L|N|J|K|V|A|W)(?![A-Za-z/]))/;
var HOME_ADDRESS2 = /(?<![A-Za-z])(?:home|postal|residential|private) address["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*:?|:|=)[ \t]{0,8}\*{0,2}((?=[^\n|]{0,80}\d)(?=[^\n|]{0,80}[A-Za-z])[^\n|;]{5,100}[^\n|;.,*\s])/i;
var MONTH2 = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)`;
var dob2 = lazy2(() => new RegExp(String.raw`(?<![A-Za-z])(?:date of birth|birth[ -]?date|birthday|d\.o\.b\.?|DOB|born(?: on)?)["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*|[:=\-–][ \t]*)?\*{0,2}[ \t]{0,4}(\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?[ -]${MONTH2}[ ,-]+\d{4}|${MONTH2}[ ]\d{1,2}(?:st|nd|rd|th)?,?[ ]\d{4})(?![A-Za-z0-9])`, "i"));
var OCTET2 = String.raw`(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)`;
var IPV42 = String.raw`(?:${OCTET2}\.){3}${OCTET2}`;
var ipLabelled2 = lazy2(() => new RegExp(String.raw`(?<![A-Za-z])(?:IP(?:v4)?(?:[ -]?(?:address|addr\.?))?|server address|gateway|DNS server)["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*|[:=][ \t]*)?\*{0,2}(${IPV42})(?![\d]|\.\d)`, "i"));
var ipPort2 = lazy2(() => new RegExp(String.raw`(?<![\d.])(${IPV42}):\d{2,5}(?![\d])`));
var IPV6_LABELLED2 = /(?<![A-Za-z])IP(?:v6)?(?:[ -]?(?:address|addr\.?))?[ \t]{0,4}(?:\bis\b[ \t]*|[:=][ \t]*)((?:[0-9a-fA-F]{1,4}:){2,7}(?::|[0-9a-fA-F]{1,4})(?::[0-9a-fA-F]{1,4}){0,6})(?![0-9a-fA-F:])/i;
var NOBODY_IP2 = /^(?:127\.|0\.|255\.)/;
var digitsOf2 = (s) => s.replace(/\D/g, "");
function personal2(text2, allow, out, inCardColumn) {
  let labelledCard;
  const push = (kind, rule, start, end) => {
    out.push({ class: "personal", kind, rule, start, end });
  };
  const digit = /\d/.test(text2);
  if (digit && /(?:\d[ -]?){12}\d/.test(text2)) each2(CARD2, text2, (m) => {
    const d = m[1].replace(/[ -]/g, "");
    if (!CARD_PREFIX2.test(d) || !luhnOk2(d)) return;
    const end = m.index + m[0].length;
    if (inCardColumn(m.index, end) || (labelledCard ??= cardLabels2(text2))(m.index)) push("card", "personal.card", m.index, end);
  });
  if (/[A-Z]{2}\d{2}/.test(text2)) each2(IBAN2, text2, (m) => {
    const compact = m[0].replace(/ /g, "");
    const want = IBAN_LENGTH2[compact.slice(0, 2)];
    if (!want || compact.length < want) return;
    let n3 = 0;
    let end = 0;
    for (; end < m[0].length && n3 < want; end++) if (m[0][end] !== " ") n3++;
    const after5 = text2[m.index + end];
    if (after5 !== void 0 && /[A-Za-z0-9]/.test(after5)) return;
    if (ibanOk2(compact.slice(0, want))) push("iban", "personal.iban", m.index, m.index + end);
  });
  if (digit && /\d{3}-\d{2}-\d{4}/.test(text2)) each2(SSN2, text2, (m) => {
    const near = text2.slice(Math.max(0, m.index - 60), m.index);
    if (SSN_LABEL2.test(near.slice(near.lastIndexOf("\n") + 1))) push("us-ssn", "personal.us-ssn", m.index, m.index + m[0].length);
  });
  if (digit && /passport|national|ni |driv/i.test(text2)) each2(GOV_ID2, text2, (m) => {
    const [start, end] = groupSpan2(m, 2);
    push(m[1] ? "passport" : "national-id", m[1] ? "personal.passport" : "personal.national-id", start, end);
  });
  const domains = (allow.mailDomains ?? []).map((d) => d.toLowerCase().replace(/^@/, ""));
  const boxes = new Set((allow.roleMailboxes ?? []).map((b) => b.toLowerCase()));
  const mail = (value, start) => {
    const v = value.toLowerCase();
    const domain = v.slice(v.lastIndexOf("@") + 1);
    if (boxes.has(v) || domains.some((d) => domain === d || domain.endsWith("." + d))) return;
    push("email", "personal.email", start, start + value.length);
  };
  if (text2.includes("@")) {
    each2(EMAIL2, text2, (m) => mail(m[0], m.index));
    each2(MAILTO2, text2, (m) => {
      const [start] = groupSpan2(m);
      mail(m[1], start);
    });
  }
  const numbers = new Set((allow.departmentNumbers ?? []).map(digitsOf2));
  const phone = (value, start) => {
    const d = digitsOf2(value);
    if (d.length < 7 || d.length > 15 || numbers.has(d)) return;
    if (!/^[0+(]/.test(value) && !/[ .\-/]/.test(value)) return;
    if (UNIT2.test(text2.slice(start + value.length, start + value.length + 9))) return;
    if (value.startsWith("+") && d.length < 8) return;
    push("phone", "personal.phone", start, start + value.length);
  };
  if (digit && /tel|phone|mobile|fax|whatsapp|home|cell/i.test(text2)) each2(PHONE_LABELLED2, text2, (m) => {
    if (/^(?:cell|home)(?![ -]?phone)/i.test(m[0]) && !/^[+(0]/.test(m[1]) && !/(?:^|\D)\d{4,}$/.test(m[1])) return;
    const [start] = groupSpan2(m);
    phone(m[1], start);
  });
  if (digit && text2.includes("+")) each2(PHONE_INTL2, text2, (m) => phone(m[0], m.index));
  if (digit && /birth|born|d\.o\.b|dob/i.test(text2)) each2(dob2(), text2, (m) => {
    const near = text2.slice(Math.max(0, m.index - 30), m.index);
    if (/^born/i.test(m[0]) && /(?:batch|lot|unit|part|order|tool|job|project|program)[^.\n]{0,16}$/i.test(near)) return;
    const [start, end] = groupSpan2(m);
    push("date-of-birth", "personal.dob", start, end);
  });
  if (/address/i.test(text2)) each2(HOME_ADDRESS2, text2, (m) => {
    const [start, end] = groupSpan2(m);
    push("home-address", "personal.address", start, end);
  });
  if (/ip/i.test(text2) || /gateway|server/i.test(text2)) for (const re of [ipLabelled2(), IPV6_LABELLED2]) each2(re, text2, (m) => {
    if (NOBODY_IP2.test(m[1])) return;
    const [start, end] = groupSpan2(m);
    push("ip-address", "personal.ip", start, end);
  });
  if (digit && /\d\.\d{1,3}:\d/.test(text2)) each2(ipPort2(), text2, (m) => {
    if (NOBODY_IP2.test(m[1])) return;
    push("ip-address", "personal.ip", m.index, m.index + m[1].length);
  });
}
var WINDOW2 = 65536;
var OVERLAP2 = 2048;
function windowed2(text2, scanOne, out) {
  for (let from = 0; ; ) {
    let to = from + WINDOW2;
    if (to < text2.length) {
      const nl2 = text2.slice(to - OVERLAP2, to).lastIndexOf("\n");
      if (nl2 >= 0) to = to - OVERLAP2 + nl2 + 1;
    } else to = text2.length;
    for (const s of scanOne(from === 0 && to === text2.length ? text2 : text2.slice(from, to), from)) out.push(from ? { ...s, start: s.start + from, end: s.end + from } : s);
    if (to >= text2.length) return;
    const back = to - OVERLAP2;
    const nl = text2.slice(back - OVERLAP2, back).lastIndexOf("\n");
    from = nl >= 0 ? back - OVERLAP2 + nl + 1 : back;
  }
}
function patternSpans2(text2, allow = {}, inCardColumn = () => false) {
  const out = [];
  if (text2.includes("-----")) privateKeys2(text2, out);
  keyMaterial2(text2, out);
  if (/sk[-_]|SK[0-9a-f]|rk_|gh[a-z]?_|github_pat_|hf_|AIza|AQ\.|xai-|gsk_|nar(?:job)?_|ncx_|ncsb_|nrl_|nb_|xox|AKIA|ASIA|eyJ|npm_|hooks\.slack|AccountKey=|whsec_|SG\.|glpat-|ya29\.|shp(?:at|ss|ca|pa)_|\.[A-Za-z0-9_-]{6}\.|:AA|pypi-|dop_v1_|r8_|pplx-|AGE-|key-|webhook/.test(text2)) shapedKeys2(text2, out);
  if (text2.includes("sig=")) each2(SAS_SIG2, text2, (m) => {
    const [start, end] = groupSpan2(m);
    out.push({ class: "secret", kind: "token", rule: "secret.key-shape", start, end });
  });
  if (text2.includes("://") && text2.includes("@")) each2(URL_PASSWORD2, text2, (m) => {
    const [start, end] = groupSpan2(m, 1, 1);
    if (!/^\$\{?|^\*+$|^<|^\[SECRET/.test(m[1]) && !PLACEHOLDER_VALUE2.test(m[1])) out.push({ class: "secret", kind: "password", rule: "secret.url-password", start, end });
  });
  if (/authorization|bearer|x-/i.test(text2)) for (const re of [AUTH_HEADER2, BASIC_HEADER2, KEY_HEADER2, BEARER2]) each2(re, text2, (m) => {
    const [start, end] = groupSpan2(m);
    out.push({ class: "secret", kind: "token", rule: "secret.auth-header", start, end });
  });
  windowed2(text2, (piece, offset) => {
    const found = [];
    if (/pass|pwd|pw|key|secret|token|code|combo|combination|pin|cred|certif|qualif|log-?in|cookie|docker|net[ \t]+use|kennwort|contrase|clave|passe|curl|mysql|door|gate|alarm|safe|keypad|lockbox/i.test(piece)) labelled2(piece, found);
    personal2(piece, allow, found, (start, end) => inCardColumn(start + offset, end + offset));
    return found;
  }, out);
  return out;
}

// src/redact/released-structure.ts
var SEPARATOR_ROW2 = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
var EMPTY_VALUE2 = /^(?:|-+|–|—|n\/?a|none|tbd|\.\.\.)$/i;
function fieldsOfLine2(line2, sep) {
  const out = [];
  let i = 0;
  while (i <= line2.length) {
    let start = i;
    let end;
    while (line2[start] === " ") start++;
    if (line2[start] === '"') {
      let j2 = start + 1;
      while (j2 < line2.length && !(line2[j2] === '"' && line2[j2 + 1] !== '"')) j2 += line2[j2] === '"' ? 2 : 1;
      out.push({ text: line2.slice(start + 1, j2), start: start + 1, end: Math.min(j2, line2.length) });
      const next2 = line2.indexOf(sep, j2);
      if (next2 < 0) break;
      i = next2 + 1;
      continue;
    }
    const next = line2.indexOf(sep, start);
    end = next < 0 ? line2.length : next;
    const raw = line2.slice(start, end).trimEnd();
    out.push({ text: raw, start, end: start + raw.length });
    if (next < 0) break;
    i = next + 1;
  }
  return out;
}
function dataRow2(line2, sep, columns2) {
  if (/[.!?]$/.test(line2.trimEnd())) return false;
  const fields = fieldsOfLine2(line2, sep);
  return fields.length === columns2 && fields.every((f) => f.text.split(/\s+/).length <= 5) && fields.some((f) => /[\d@!#$%^&*+=]|[a-z][A-Z]/.test(f.text));
}
function delimitedHeader2(line2) {
  if (line2.length > 400 || !/[,;\t]/.test(line2) || !/pass|pwd|secret|token|key|cred|pin|comb|code|phone|tel|mobile|contact|address|birth|dob|mail|ssn|social|national/i.test(line2) || /^[ \t]*[|#{[]|"[ \t]*:/.test(line2)) return void 0;
  for (const sep of [",", "	", ";"]) {
    const names = fieldsOfLine2(line2.replace(/\r$/, ""), sep);
    if (names.length >= 2 && names.every((n3) => n3.text.split(/\s+/).length <= 4 && !/[\d:=.!?{}]/.test(n3.text)) && names.some((n3) => headerClass2(normalizeHeader2(n3.text)))) return { sep, columns: names.length };
  }
  return void 0;
}
function declaredCells2(text2, wanted) {
  const lines = text2.split("\n");
  const offsets = [];
  let at = 0;
  for (const l of lines) {
    offsets.push(at);
    at += l.length + 1;
  }
  const out = [];
  const used = new Array(lines.length).fill(false);
  let blankFrom = -1;
  let blankTo = -1;
  const afterBlanks = (j2) => {
    if (j2 >= blankFrom && j2 < blankTo) return blankTo;
    let k = j2;
    while (k < lines.length && !lines[k].trim()) k++;
    blankFrom = j2;
    blankTo = k;
    return k;
  };
  for (let i = 1; i < lines.length; i++) {
    if (!SEPARATOR_ROW2.test(lines[i]) || !lines[i].includes("-") || !lines[i - 1].includes("|")) continue;
    const headers = cellsOfLine2(lines[i - 1]).map((c) => normalizeHeader2(c.text));
    used[i - 1] = used[i] = true;
    const mine = headers.map((h) => h && wanted(h) ? h : null);
    let j2 = i + 1;
    for (; j2 < lines.length; j2++) {
      if (!lines[j2].trim()) {
        const k = afterBlanks(j2);
        if (lines[k]?.trim().startsWith("|") && cellsOfLine2(lines[k]).length === headers.length && !SEPARATOR_ROW2.test(lines[k + 1] ?? "")) {
          j2 = k - 1;
          continue;
        }
        break;
      }
      if (!lines[j2].includes("|")) break;
      used[j2] = true;
      cellsOfLine2(lines[j2]).forEach((c, k) => {
        const h = mine[k];
        if (h && !EMPTY_VALUE2.test(c.text)) out.push({ header: h, start: offsets[j2] + c.start, end: offsets[j2] + c.end });
      });
    }
    i = j2 - 1;
  }
  for (let i = 0; i < lines.length; i++) {
    if (used[i]) continue;
    const head = lines[i].replace(/\r$/, "");
    if (!head.trim() || head.trim().startsWith("|")) continue;
    for (const sep of [",", "	", ";"]) {
      const names = fieldsOfLine2(head, sep);
      if (names.length < 2) continue;
      if (/"\s*:|^\s*[{[]/.test(head)) continue;
      if (names.some((n3) => n3.text.split(/\s+/).length > 5 || /[.!?]$/.test(n3.text) && !/\bno\.$/i.test(n3.text))) continue;
      if (names.some((n3) => /[:=](?!\s*$)|[{}]/.test(n3.text))) continue;
      const mine = names.map((n3) => {
        const h = normalizeHeader2(n3.text);
        return h && wanted(h) ? h : null;
      });
      if (!mine.some(Boolean)) continue;
      let j2 = i + 1;
      for (; j2 < lines.length && !used[j2]; j2++) {
        const row2 = lines[j2].replace(/\r$/, "");
        if (!row2.trim()) {
          const k = afterBlanks(j2);
          if (k < lines.length && !used[k] && dataRow2(lines[k].replace(/\r$/, ""), sep, names.length)) {
            j2 = k - 1;
            continue;
          }
          break;
        }
        const fields = fieldsOfLine2(row2, sep);
        if (fields.length < 2 || Math.abs(fields.length - names.length) > 1) break;
        used[j2] = true;
        fields.forEach((f, k) => {
          const h = mine[k];
          if (h && !EMPTY_VALUE2.test(f.text)) out.push({ header: h, start: offsets[j2] + f.start, end: offsets[j2] + f.end });
        });
      }
      used[i] = true;
      i = j2 - 1;
      break;
    }
  }
  return out;
}
function declaredRows2(text2, wanted) {
  const lines = text2.split("\n");
  let at = 0;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line2 = lines[i];
    const lineAt2 = at;
    at += line2.length + 1;
    const t = line2.trim();
    if (!t.startsWith("|") || !t.endsWith("|")) continue;
    if (SEPARATOR_ROW2.test(lines[i + 1] ?? "")) continue;
    const cells = cellsOfLine2(line2);
    if (cells.length !== 2) continue;
    const h = normalizeHeader2(cells[0].text);
    const v = cells[1];
    if (h && wanted(h) && !EMPTY_VALUE2.test(v.text) && !wanted(normalizeHeader2(v.text))) out.push({ header: h, start: lineAt2 + v.start, end: lineAt2 + v.end });
  }
  return out;
}

// src/redact/released-scan.ts
var list2 = (v) => v === void 0 ? [] : Array.isArray(v) ? v : [v];
var lower2 = (v) => list2(v).map((x) => x.trim().toLowerCase());
var escape2 = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function inScope2(label, c) {
  const m = label.match;
  const content = m.column !== void 0 || m.words !== void 0;
  if (m.library !== void 0 && !lower2(m.library).includes((c.library ?? "").toLowerCase())) return false;
  if (m.folder !== void 0) {
    const folder = (c.folder ?? (c.path ? c.path.replace(/\\/g, "/").split("/").slice(0, -1).join("/") : "")).replace(/\\/g, "/").toLowerCase();
    if (!lower2(m.folder).some((f) => {
      const want = f.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      return folder === want || folder.startsWith(want + "/");
    })) return false;
  }
  if (m.heading !== void 0) {
    const have = (c.headings ?? []).map(normalizeHeader2);
    if (!list2(m.heading).map(normalizeHeader2).some((h) => have.includes(h))) return false;
  }
  for (const [key2, value] of [["department", c.department], ["documentClass", c.documentClass]]) {
    const want = m[key2];
    if (want === void 0) continue;
    if (value === void 0 ? !content : !lower2(want).includes(value.trim().toLowerCase())) return false;
  }
  return true;
}
var addColumn2 = (columns2, header, d) => {
  const h = normalizeHeader2(header);
  columns2.set(h, [...columns2.get(h) ?? [], d]);
};
function withAbove2(context, text2) {
  let heading = "";
  let about = "";
  for (let i = (context.headings?.length ?? 0) - 1; i >= 0 && !heading; i--) {
    const tier = headingLabel2(context.headings[i]);
    if (tier === "listed") about = "## Secrets overview";
    else if (tier) heading = tier === "sure" ? keyLabel2(context.headings[i]) ? "## API keys" : "## Passwords" : tier === "code" ? "## Door codes" : "## Certificates";
  }
  if (heading === "## API keys" && context.headings.some((h) => headingLabel2(h) === "sure" && !keyLabel2(h))) heading = "## Passwords";
  heading ||= about;
  const carried2 = context.above?.split("\n") ?? [];
  const isRow = (l) => l.startsWith("|") || l.startsWith("");
  const rows = carried2.filter(isRow).map((l) => l.startsWith("") ? l.slice(1) : l).join("\n");
  const delimited = carried2.some((l) => l.startsWith(""));
  const labels = [...heading ? [heading] : [], ...carried2.filter((l) => !isRow(l))].join("\n");
  const row2 = rows && !delimited ? /(?:^|\n)[ \t]*\|/.exec(text2) : null;
  if (!labels && !row2 && !delimited) return void 0;
  const own = labels || delimited ? /^(?:[ \t]*(?:#{1,6}[ \t][^\n]*)?\n)*/.exec(text2)[0].length : 0;
  const front = labels ? labels.length + 1 : 0;
  const at = delimited ? own : row2 ? Math.max(own, row2.index + (row2[0].startsWith("\n") ? 1 : 0)) : text2.length;
  const middle = row2 || delimited ? rows.length + 1 : 0;
  const full = text2.slice(0, own) + (labels ? `${labels}
` : "") + text2.slice(own, at) + (row2 || delimited ? `${rows}
` : "") + text2.slice(at);
  return { text: full, place: (p) => {
    if (p <= own) return p;
    const q = p - front;
    return q <= own ? own : q <= at ? q : q <= at + middle ? at : q - middle;
  } };
}
var HEAD_ALONE2 = /^(?:\*{0,2})(?:(?:admin|user|root|login|default|new|wi-?fi|network|panel|hmi) )?(?:password|passwd|passphrase|passcode|passwort|kennwort)s?(?:\*{0,2}):?$/i;
var PLACEHOLDER3 = /\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):[^\]\n]{0,120}\]/g;
function scan2(text2, context = {}, options = {}) {
  const policy = options.policy ?? defaultPolicy();
  const labels = policy.labels.filter((l) => inScope2(l, context));
  const whole = text2;
  const above = context.column === void 0 ? withAbove2(context, text2) : void 0;
  if (above) text2 = above.text;
  const table = /[|,;\t]/.test(text2);
  const cardHeader = (h) => cardHeaders2().has(h);
  const cardCells = table && /\d{4}/.test(text2) ? [...declaredCells2(text2, cardHeader), ...declaredRows2(text2, cardHeader)].sort((a, b) => a.start - b.start) : [];
  const cardStarts = cardCells.map((c) => c.start);
  const oneCardCell = context.column !== void 0 && cardHeader(normalizeHeader2(context.column));
  const found = [...patternSpans2(text2, policy.allow, (start, end) => {
    if (oneCardCell) return true;
    const c = cardCells[after2(cardStarts, start) - 1];
    return !!c && end <= c.end;
  })];
  if (table || context.column !== void 0) {
    const columns2 = /* @__PURE__ */ new Map();
    for (const l of labels) for (const header of list2(l.match.column)) addColumn2(columns2, header, { class: l.class, kind: l.name, rule: "structure.column", label: l.name, ...l.fromProject ? { fromProject: true } : {} });
    const wanted = (h) => columns2.has(h) || !!headerClass2(h);
    const declared = (h) => {
      const own = headerClass2(h);
      return [...own ? [own] : [], ...columns2.get(h) ?? []];
    };
    if (table) for (const cell of [...declaredCells2(text2, wanted), ...declaredRows2(text2, wanted)]) for (const d of declared(cell.header)) {
      if (d.class === "secret" && d.label === void 0 && notAValue2(text2.slice(cell.start, cell.end), cell.header)) continue;
      found.push({ ...d, start: cell.start, end: cell.end });
    }
    if (context.column !== void 0 && text2.length) for (const d of declared(normalizeHeader2(context.column))) found.push({ ...d, start: 0, end: text2.length });
  }
  if (above) {
    for (let i = found.length - 1; i >= 0; i--) {
      const f = found[i];
      const start = above.place(f.start);
      const end = above.place(f.end);
      if (end <= start) found.splice(i, 1);
      else found[i] = { ...f, start, end };
    }
    text2 = whole;
  }
  const under = context.headings?.[context.headings.length - 1];
  if (under && HEAD_ALONE2.test(under)) {
    const span = loneValue2(text2, 0);
    if (span) found.push({ class: "secret", kind: "password", rule: "secret.labelled", start: span[0], end: span[1] });
  }
  for (const l of labels) {
    const extra = { class: l.class, kind: l.name, label: l.name, ...l.fromProject ? { fromProject: true } : {} };
    for (const word2 of list2(l.match.words)) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape2(word2.trim()).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "giu");
      for (let m = re.exec(text2); m; m = re.exec(text2)) found.push({ ...extra, rule: "policy.words", start: m.index, end: m.index + m[0].length });
    }
    if (l.match.column === void 0 && l.match.words === void 0 && l.match.tableColumn === void 0 && text2.length) found.push({ ...extra, rule: "policy.label", start: 0, end: text2.length });
  }
  const taken = [];
  if (text2.includes("[")) for (let m = new RegExp(PLACEHOLDER3.source, "g"), x = m.exec(text2); x; x = m.exec(text2)) taken.push([x.index, x.index + x[0].length]);
  const phrases = new Set((policy.allow.phrases ?? []).map((p) => p.toLowerCase()));
  const takenStarts = taken.map(([a]) => a);
  const meets = (f) => {
    const t = taken[after2(takenStarts, f.end - 1) - 1];
    return !!t && f.start < t[1];
  };
  const kept3 = found.filter((f) => f.end > f.start && !meets(f) && !(f.class === "personal" && phrases.has(text2.slice(f.start, f.end).toLowerCase())));
  if (context.librarySensitive === true && text2.length) kept3.push({ class: "sensitive", kind: "library", rule: "library.sensitive", start: 0, end: text2.length });
  return kept3.sort((a, b) => a.start - b.start || b.end - a.end);
}

// src/redact/openers.ts
var WORD = /pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot[ _-]de[ _-]passe|clave|secret|token|credentials?|(?<![a-z])(?:keys?|codes?|pins?|combinations?|combo)(?![a-z])/gi;
var VERB_END = /(?:(?<![\p{L}])(?:is|are|was|were|be|to|now|follows|below)|[ \t][-–—]|…|\.\.\.)[ \t]*[*_"'”’)\]]*$/iu;
var GOES_ON = /(?<![\p{L}])(?:is|are|was|were|be|to|now|follows|below)[ \t]*[*_"'”’)\]]*$/iu;
var FINISHED = /(?:[^\s.!?]+[ \t]+){3}[^\s.!?]+[.!?]["'”’)\]*_]{0,3}[ \t]/;
var COLON_END3 = /[:=][ \t]*[*_"'”’)\]]*$/;
var MARK2 = /^[ \t]{0,12}(?:(?:[-*+]|>|\d{1,3}[.)])[ \t]{1,4})?/;
var HEADING3 = /^[ \t]{0,3}#{1,6}[ \t]+(.*)$/;
var ENDS_WITH_LABEL = /(?<![\p{L}])(?:pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot[ _-]de[ _-]passe|clave|secrets?|tokens?|credentials?|keys?|codes?|pins?|combinations?|combo|log-?ins?)$/iu;
var onlyALabel = (t) => {
  const open = t.replace(/\([^()]{0,200}\)/g, " ");
  let end = open.length;
  while (end > 0 && /[\s\d*_`"'”’)\]>.:;,!?…|#–—-]/u.test(open[end - 1])) end--;
  const core = open.slice(0, end);
  const word2 = ENDS_WITH_LABEL.exec(core);
  return !!word2 && !hasVerb(core.slice(0, word2.index));
};
var onlyHere = (t) => /^(?:here|these|below) (?:are|is) /i.test(t.replace(/[*_`]/g, ""));
var LOGIN_WORD = /log-?ins?/gi;
var ONE_BY_ONE = 12;
var ROUND = /* @__PURE__ */ (() => {
  const out = [];
  for (let n3 = 2; out.length < 64; n3++) {
    let prime = true;
    for (let d = 2; d * d <= n3; d++) if (n3 % d === 0) {
      prime = false;
      break;
    }
    if (prime) out.push(Math.cbrt(n3) % 1 * 2 ** 32 >>> 0);
  }
  return out;
})();
var START = [1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225];
function sha256(text2) {
  const bytes = new TextEncoder().encode(text2);
  const blocks = (bytes.length + 8 >> 6) + 1;
  const data = new DataView(new ArrayBuffer(blocks * 64));
  new Uint8Array(data.buffer).set(bytes);
  data.setUint8(bytes.length, 128);
  data.setUint32(blocks * 64 - 8, Math.floor(bytes.length / 536870912));
  data.setUint32(blocks * 64 - 4, bytes.length * 8 >>> 0);
  const h = [...START];
  const w = new Int32Array(64);
  const turn = (x, n3) => x >>> n3 | x << 32 - n3;
  for (let block = 0; block < blocks; block++) {
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? data.getInt32(block * 64 + i * 4) : w[i - 16] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ w[i - 15] >>> 3) + w[i - 7] + (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ w[i - 2] >>> 10) | 0;
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const one = k + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + (e & f ^ ~e & g) + ROUND[i] + w[i] | 0;
      const two = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
      k = g;
      g = f;
      f = e;
      e = d + one | 0;
      d = c;
      c = b;
      b = a;
      a = one + two | 0;
    }
    [a, b, c, d, e, f, g, k].forEach((x, i) => {
      h[i] = h[i] + x | 0;
    });
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
function candidates(lines, digest) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line2 = lines[i].replace(/\r$/, "");
    if (line2.length > 2e3) continue;
    const list3 = listOpener(line2);
    const column = line2.trimStart().startsWith("|") && (() => {
      const cells = cellsOfLine(line2);
      return cells.some((c) => columnLabel(c.text) !== void 0);
    })();
    WORD.lastIndex = 0;
    let word2 = WORD.exec(line2);
    let login;
    if (!word2) {
      if (!list3 && !column) continue;
      LOGIN_WORD.lastIndex = 0;
      word2 = LOGIN_WORD.exec(line2);
      if (!word2) continue;
      login = true;
    }
    const t = line2.trim();
    const heading = HEADING3.exec(line2);
    const under = !heading && setextDepth(line2, lines[i + 1] ?? "") > 0;
    let kind;
    if (heading || under) {
      if (headingLabel(heading ? heading[1] : t) === void 0) continue;
      kind = "heading";
    } else {
      const words = t.replace(MARK2, "").split(/\s+/).length;
      if (!(list3 || column || COLON_END3.test(t) || VERB_END.test(t) || words <= 4 || leadInLine(t) && leadLabel(t) !== void 0)) continue;
      const before = line2.slice(0, word2.index).replace(MARK2, "");
      const running = /[.!?]["'”’)\]*_]{0,3}[ \t]/.test(before) || (before.match(/(?:^|[ \t])["'“‘(\[*_]{0,3}[\p{L}\p{N}]/gu)?.length ?? 0) >= 4;
      kind = !/[:=]/.test(line2.slice(word2.index)) && (running && GOES_ON.test(t) || FINISHED.test(before)) ? "sentence" : "label";
      if (kind === "sentence" && onlyALabel(t)) kind = "label";
      if (list3?.sentence && !leadInLine(t) && !/[:=]/.test(line2.slice(word2.index)) && (LEADS_IN.test(t.replace(/[*_`]/g, "")) || onlyHere(t))) kind = "sentence";
      if (column || kind === "sentence" && !hasVerb(t)) kind = "label";
    }
    out.push({ id: `op-${sha256(JSON.stringify([digest, i + 1, line2])).slice(0, 24)}`, index: i, kind, ...login ? { login } : {} });
  }
  return out;
}
function readOpeners(text2, acted, again, clearances = [], above) {
  const lines = text2.split("\n");
  const starts = [];
  let at = 0;
  for (const l of lines) {
    starts.push(at);
    at += l.length + 1;
  }
  const lineOf = (p) => {
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (starts[mid] <= p) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  };
  const all = acted.some((x) => x.f.class === "secret") ? candidates(lines, sha256(JSON.stringify([above ?? null, text2]))) : [];
  const without2 = (these) => {
    const copy = [...lines];
    const q = (w) => "q".repeat(w.length);
    for (const c of these) {
      const line2 = copy[c.index].replace(WORD, q);
      copy[c.index] = c.login ? line2.replace(LOGIN_WORD, q) : line2;
    }
    return copy.join("\n");
  };
  const gone = (these) => {
    const other = again(without2(these));
    const own = new Set(these.map((c) => c.index));
    const out2 = /* @__PURE__ */ new Set();
    const covered = new Uint8Array(text2.length);
    for (const { f } of other) covered.fill(1, f.start, f.end);
    for (const { f } of acted) {
      if (f.class !== "secret") continue;
      for (let p = f.start; p < f.end; p++) if (!covered[p] && !/\s/.test(text2[p])) {
        const n3 = lineOf(p);
        if (!own.has(n3)) out2.add(n3);
        break;
      }
    }
    return out2;
  };
  const openers = [];
  const byLine = /* @__PURE__ */ new Map();
  const lead = (c) => ({ line: c.index + 1, kind: c.kind });
  if (all.length) {
    const any = gone(all);
    if (any.size) {
      const count = /* @__PURE__ */ new Map();
      const given = /* @__PURE__ */ new Set();
      const sentences = all.filter((c) => c.kind === "sentence");
      if (sentences.length <= ONE_BY_ONE) for (const c of sentences) {
        const own = all.length === 1 ? any : gone([c]);
        if (own.size) {
          count.set(c, own.size);
          for (const n3 of own) {
            given.add(n3);
            byLine.set(n3, lead(c));
          }
        }
      }
      for (const n3 of any) {
        if (given.has(n3)) continue;
        let lo = 0;
        let hi = all.length;
        while (lo < hi) {
          const mid = lo + hi >> 1;
          if (all[mid].index < n3) lo = mid + 1;
          else hi = mid;
        }
        const c = all[lo - 1];
        if (c) {
          count.set(c, (count.get(c) ?? 0) + 1);
          byLine.set(n3, lead(c));
        }
      }
      for (const c of all) {
        const masks = count.get(c);
        if (masks) openers.push({ id: c.id, line: c.index + 1, kind: c.kind, masks });
      }
    }
  }
  const named = new Set(clearances.map((c) => c.opener));
  const reported = new Set(openers.map((o) => o.id));
  const chosen = all.filter((c) => c.kind === "sentence" && reported.has(c.id) && named.has(c.id));
  const cleared = clearances.map((c) => {
    const reason = !reported.has(c.opener) ? "not_reported" : chosen.some((x) => x.id === c.opener) ? void 0 : "not_a_sentence";
    return { opener: c.opener, by: c.by, lifted: 0, applied: reason === void 0, ...reason ? { reason } : {} };
  });
  if (!chosen.length) return { acted: [...acted], openers, cleared, byLine };
  const rest = again(without2(chosen));
  const kept3 = /* @__PURE__ */ new Set();
  let from = lines.length;
  const filler = fillers(lines);
  for (const c of chosen) {
    from = Math.min(from, c.index + 1);
    let n3 = c.index + 1;
    while (n3 < lines.length && filler(n3)) n3++;
    for (let i = c.index; i <= n3; i++) kept3.add(i);
  }
  const out = [];
  const lifted = /* @__PURE__ */ new Set();
  for (const x of acted) {
    const first = lineOf(x.f.start);
    const last = lineOf(Math.max(x.f.start, x.f.end - 1));
    let held = x.f.class !== "secret" || first < from;
    for (let n3 = first; n3 <= last && !held; n3++) held = kept3.has(n3);
    if (held) {
      out.push(x);
      continue;
    }
    let stays = 0;
    for (const y of rest) {
      const start = Math.max(x.f.start, y.f.start);
      const end = Math.min(x.f.end, y.f.end);
      if (end > start) {
        out.push({ ...y, f: { ...y.f, start, end } });
        stays += end - start;
      }
    }
    if (stays < x.f.end - x.f.start) lifted.add(first);
  }
  for (const n3 of lifted) {
    const by = [...chosen].reverse().find((c) => c.index < n3) ?? chosen[0];
    cleared.find((c) => c.opener === by.id).lifted++;
  }
  return { acted: out.sort((a, b) => a.f.start - b.f.start || b.f.end - a.f.end), openers, cleared, byLine };
}

// src/redact/within.ts
var sorted = (all) => {
  let far = 0;
  return { all, reach: all.map((f) => far = Math.max(far, f.end)) };
};
var reads = /* @__PURE__ */ new WeakMap();
function readOf(document, context, policy) {
  const { library, path: path24, folder, department, documentClass } = context;
  const known = { ...library !== void 0 ? { library } : {}, ...path24 !== void 0 ? { path: path24 } : {}, ...folder !== void 0 ? { folder } : {}, ...department !== void 0 ? { department } : {}, ...documentClass !== void 0 ? { documentClass } : {} };
  let of = reads.get(document);
  if (!of) reads.set(document, of = /* @__PURE__ */ new WeakMap());
  let under = of.get(policy);
  if (!under) of.set(policy, under = /* @__PURE__ */ new Map());
  const key2 = JSON.stringify(known);
  let read2 = under.get(key2);
  if (!read2) under.set(key2, read2 = { found: sorted(scan(document.text, known, { policy })), was: sorted(scan2(document.text, known, { policy })) });
  return read2;
}
function places(read2, document, from, text2) {
  const near = document.slice(from, from + 2 * text2.length + 4096).indexOf(text2);
  if (near >= 0) return [[0, from + near, text2.length]];
  if (!read2.lines) {
    read2.lines = /* @__PURE__ */ new Map();
    for (let at2 = 0; at2 <= document.length; ) {
      const nl = document.indexOf("\n", at2);
      const end = nl < 0 ? document.length : nl;
      const line2 = document.slice(at2, end);
      const body = line2.trim();
      if (body) {
        const where = at2 + line2.indexOf(body);
        const have = read2.lines.get(body);
        if (have) have.push(where);
        else read2.lines.set(body, [where]);
      }
      at2 = end + 1;
    }
  }
  const out = [];
  let at = from;
  let pos = 0;
  for (const line2 of text2.split("\n")) {
    const body = line2.trim();
    const have = body ? read2.lines.get(body) : void 0;
    if (have) {
      let lo = 0;
      let hi = have.length;
      while (lo < hi) {
        const mid = lo + hi >> 1;
        if (have[mid] < at) lo = mid + 1;
        else hi = mid;
      }
      const where = have[lo];
      if (where !== void 0) {
        out.push([pos + line2.indexOf(body), where, body.length]);
        at = where + body.length;
      }
    }
    pos += line2.length + 1;
  }
  return out;
}
function fromDocuments(within3, text2, context, policy) {
  const found = [];
  const was = [];
  const pages = /* @__PURE__ */ new Map();
  const labelled3 = context.headings?.some((h) => headingLabel(h) !== void 0) === true;
  for (const { document, from } of within3) {
    const read2 = readOf(document, context, policy);
    const at = places(read2, document.text, from, text2);
    if (!at.length) continue;
    const ends = at.map((p) => p[1] + p[2]);
    const first = at[0][1];
    const last = ends[ends.length - 1];
    const take = ({ all, reach }, out) => {
      let n3 = 0;
      let top = all.length;
      while (n3 < top) {
        const mid = n3 + top >> 1;
        if (reach[mid] <= first) n3 = mid + 1;
        else top = mid;
      }
      for (; n3 < all.length && all[n3].start < last; n3++) {
        const f = all[n3];
        let lo = 0;
        let hi = ends.length;
        while (lo < hi) {
          const mid = lo + hi >> 1;
          if (ends[mid] <= f.start) lo = mid + 1;
          else hi = mid;
        }
        for (let i = lo; i < at.length && at[i][1] < f.end; i++) {
          const [here, there, length] = at[i];
          const start = Math.max(f.start, there) - there + here;
          const end = Math.min(f.end, there + length) - there + here;
          if (end > start) out.push({ ...f, start, end });
        }
      }
    };
    take(read2.found, found);
    take(read2.was, was);
    read2.pages ??= contentsPages(document.text);
    for (const [start, end] of labelled3 ? [] : read2.pages) for (const [here, there, length] of at) if (start >= there && end <= there + length) pages.set(start - there + here, end - there + here);
  }
  return { found, was, pages };
}

// src/redact/items.ts
var itemDigest = (masked, places4) => sha256(JSON.stringify(["nexus.redaction-item/1", masked, places4]));
var itemId = (digest, line2, start, end, rule) => `it-${sha256(JSON.stringify([digest, line2, start, end, rule])).slice(0, 32)}`;
var ITEM2 = /^it-[0-9a-f]{32}$/;
var nameOf = (v) => typeof v === "string" && v.length <= 500 && /[\p{L}\p{N}]/u.test(v.replace(new RegExp("\\p{Default_Ignorable_Code_Point}", "gu"), "")) ? v.trim() : void 0;
var same2 = (a, b) => {
  const n3 = (s) => s.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  return n3(a) === n3(b);
};
var echo = (v) => typeof v === "string" && ITEM2.test(v) ? v : "";
function readApprovals(given) {
  if (given === void 0) return { usable: [], notApplied: [] };
  if (!Array.isArray(given)) return { usable: [], notApplied: [{ item: "", reason: "malformed" }] };
  const usable = [];
  const notApplied = [];
  for (const a of given) {
    const o = a && typeof a === "object" ? a : {};
    const item = o["item"];
    if (typeof item !== "string" || !item) {
      notApplied.push({ item: "", reason: "malformed" });
      continue;
    }
    const by_writer = nameOf(o["by_writer"]);
    const by_publisher = nameOf(o["by_publisher"]);
    if (by_writer === void 0 || by_publisher === void 0) notApplied.push({ item: echo(item), reason: "name_missing" });
    else if (same2(by_writer, by_publisher)) notApplied.push({ item: echo(item), reason: "same_name" });
    else if (!ITEM2.test(item)) notApplied.push({ item: "", reason: "unknown_item" });
    else usable.push({ item, by_writer, by_publisher });
  }
  return { usable, notApplied };
}

// src/redact/guard.ts
var letters = (n3) => {
  let s = "";
  for (let i = n3; i >= 0; i = Math.floor(i / 26) - 1) s = String.fromCharCode(65 + i % 26) + s;
  return s;
};
function createTokenMap() {
  const byValue = /* @__PURE__ */ new Map();
  const byToken = /* @__PURE__ */ new Map();
  const counts = /* @__PURE__ */ new Map();
  return {
    tokenFor(kind, value, cls = "personal") {
      const key2 = `${cls}\0${kind}\0${value}`;
      const have = byValue.get(key2);
      if (have) return have;
      const n3 = counts.get(kind) ?? 0;
      counts.set(kind, n3 + 1);
      const token = `[${cls.toUpperCase()}:${kind}:${letters(n3)}]`;
      byValue.set(key2, token);
      byToken.set(token, value);
      return token;
    },
    restore: (text2) => text2.replace(/\[(?:PERSONAL|SECRET):[^\]\n]{1,80}:[A-Z]+\]/g, (t) => byToken.get(t) ?? t),
    get size() {
      return byToken.size;
    },
    toJSON: () => ({})
  };
}
var emptyCounts = () => ({ masked: {}, blocked: 0 });
var bump = (c, cls, kind, n3) => {
  const k = c[cls] ??= {};
  k[kind] = (k[kind] ?? 0) + n3;
};
var totalOf = (c, cls) => Object.values(c[cls] ?? {}).reduce((a, b) => a + b, 0);
var isQuiet = (c) => c.blocked === 0 && totalOf(c.masked, "secret") + totalOf(c.masked, "personal") + totalOf(c.masked, "sensitive") === 0;
var Tally = class {
  sources = /* @__PURE__ */ new Map();
  add(source, counts) {
    if (isQuiet(counts)) return;
    const have = this.sources.get(source) ?? emptyCounts();
    this.sources.set(source, have);
    have.blocked = Math.max(have.blocked, counts.blocked);
    for (const [cls, kinds] of Object.entries(counts.masked)) for (const [kind, n3] of Object.entries(kinds)) {
      const k = have.masked[cls] ??= {};
      k[kind] = Math.max(k[kind] ?? 0, n3);
    }
  }
  merge(other) {
    for (const [k, v] of other.sources) this.add(k, v);
  }
  counts() {
    const out = emptyCounts();
    for (const c of this.sources.values()) {
      out.blocked += c.blocked;
      for (const [cls, kinds] of Object.entries(c.masked)) for (const [kind, n3] of Object.entries(kinds)) bump(out.masked, cls, kind, n3);
    }
    return out;
  }
};
var CODE_KINDS = ["access-code", "pin"];
var PAGE_KIND = "contents_page";
var many2 = (n3, one, more) => `${n3} ${n3 === 1 ? one : more}`;
function notice(counts, policy = defaultPolicy()) {
  if (isQuiet(counts)) return void 0;
  const parts = [];
  const kinds = counts.masked.secret ?? {};
  const codes = CODE_KINDS.reduce((n3, k) => n3 + (kinds[k] ?? 0), 0);
  const listed = kinds["listed"] ?? 0;
  const pages = kinds[PAGE_KIND] ?? 0;
  const secrets = totalOf(counts.masked, "secret") - codes - listed - pages;
  if (secrets) parts.push(Object.keys(kinds).filter((k) => !CODE_KINDS.includes(k) && k !== "listed" && k !== PAGE_KIND).every((k) => k === "password") ? many2(secrets, "password", "passwords") : many2(secrets, "secret", "secrets"));
  if (listed) parts.push(`${many2(listed, "line", "lines")} listed under a passwords label`);
  if (pages) parts.push(`${many2(pages, "page number", "page numbers")} of a table of contents`);
  const personal3 = totalOf(counts.masked, "personal");
  if (personal3) parts.push(many2(personal3, "personal detail", "personal details"));
  const sensitive = totalOf(counts.masked, "sensitive");
  if (sensitive) parts.push(many2(sensitive, "sensitive item", "sensitive items"));
  const clauses = [];
  if (codes) clauses.push(`${many2(codes, "access code", "access codes")} ${codes === 1 ? "was" : "were"} masked for models`);
  if (parts.length) clauses.push(`${parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0]} ${secrets + listed + pages + personal3 + sensitive === 1 ? "was" : "were"} masked`);
  if (counts.blocked) clauses.push(`${many2(counts.blocked, "passage", "passages")} ${counts.blocked === 1 ? "was" : "were"} withheld`);
  const rev = policy.revision === null ? "built-in policy" : `policy revision ${policy.revision}`;
  const unused = policy.extended && policy.invalid !== void 0 ? " The redaction policy cannot be used; the built-in rules were applied." : "";
  return { policyRevision: policy.revision, rulesVersion: RULES_VERSION, masked: counts.masked, blocked: counts.blocked, sentence: `${clauses.join(" and ")} (${rev}).${unused}` };
}
function resolvePoint(policy, point, destination) {
  if (point !== "model" && point !== "local" && point !== "hosted") return point;
  if (point === "hosted") return "hosted";
  return isLocalDestination(policy, destination) ? "local" : "hosted";
}
var SEVERITY = { secret: 3, personal: 2, sensitive: 1 };
function dropPersonalListed(text2, due) {
  if (!due.some((x) => x.f.rule === "secret.listed")) return due;
  const spans = [];
  for (const { f } of due.filter((x) => x.f.class === "personal" && x.f.rule.startsWith("personal.")).sort((a, b) => a.f.start - b.f.start)) {
    const last = spans[spans.length - 1];
    if (last && f.start <= last[1]) last[1] = Math.max(last[1], f.end);
    else spans.push([f.start, f.end]);
  }
  if (!spans.length) return due;
  const ends = spans.map((s) => s[1]);
  const other = /[\p{L}\p{N}]/u;
  return due.filter(({ f }) => {
    if (f.rule !== "secret.listed") return true;
    let at = f.start;
    let i = after(ends, f.start);
    if (i >= spans.length || spans[i][0] >= f.end) return true;
    for (; i < spans.length && spans[i][0] < f.end; i++) {
      if (other.test(text2.slice(at, Math.max(at, spans[i][0])))) return true;
      at = spans[i][1];
    }
    return other.test(text2.slice(at, Math.max(at, f.end)));
  });
}
function insideOf(spans) {
  const joined = [];
  for (const { f } of [...spans].sort((a, b) => a.f.start - b.f.start)) {
    const last = joined[joined.length - 1];
    if (last && f.start <= last[1]) last[1] = Math.max(last[1], f.end);
    else joined.push([f.start, f.end]);
  }
  const ends = joined.map((s) => s[1]);
  return (f) => {
    const s = joined[after(ends, f.end - 1)];
    return !!s && s[0] <= f.start;
  };
}
function keptFromReleased(text2, at, acted, was) {
  if (at === "terminal") {
    const sure = insideOf(acted.filter((x) => !isCodeTier(x.f.rule)));
    return was.filter(({ f }) => {
      const v = text2.slice(f.start, f.end);
      return f.rule === "secret.labelled" && !/\s/.test(v) && !/^\+?[\d().-]+$/.test(v) && strongSecret(v) && !sure(f);
    }).map((x) => ({ ...x, f: { ...x.f, released: true } }));
  }
  const masked = insideOf(acted);
  return was.filter((x) => !masked(x.f)).map((x) => x.f.class !== "secret" ? { ...x, f: { ...x.f, released: true } } : { a: x.a, hidden: x.hidden || !isCodeTier(x.f.rule), from: x.f.rule, f: { ...x.f, kind: "listed", rule: "secret.listed", released: true } });
}
var BY_A_LABEL = ["secret.labelled", "secret.listed", "secret.code"];
function contentsRead(text2, at, context, findings, acted, proven) {
  const mayBePage = (f) => f.class === "secret" && BY_A_LABEL.includes(f.rule) && f.end - f.start <= 4 && /^\d+$/.test(text2.slice(f.start, f.end));
  if (!findings.some(mayBePage)) return { findings, acted };
  const pages = proven ?? new Map(contentsPages(text2, context.headings));
  const isPage = (f) => mayBePage(f) && pages.get(f.start) === f.end;
  if (at === "terminal") return { findings: findings.filter((f) => !isPage(f)), acted: acted.filter((x) => !isPage(x.f)) };
  return { findings, acted: acted.map((x) => isPage(x.f) ? { ...x, page: true } : x) };
}
var placeholderKind = (kind) => kind.replace(/[\[\]\n]/g, " ");
function guard(text2, point, destination, role, context = {}, options = {}) {
  const policy = options.policy ?? defaultPolicy();
  const at = resolvePoint(policy, point, destination);
  const restore = (answer2) => options.tokens ? options.tokens.restore(answer2) : answer2;
  const refuse = (reason, findings2 = []) => ({ text: "", action: "refuse", point: at, counts: { masked: {}, blocked: 1 }, findings: findings2, reason, restore });
  if (policy.invalid !== void 0 && (at === "hosted" || at === "agent")) return refuse(`the redaction policy cannot be used (${policy.invalid}), so nothing is sent to a hosted model until it is fixed`);
  if (at === "hosted" && !hostedAllowed(policy, destination)) return refuse("the redaction policy does not allow requests to this provider");
  const reader = options.reader && { at: resolvePoint(policy, options.reader.point, void 0), role: options.reader.role };
  const judge = (f) => {
    const printed2 = at === "published" && !!options.items;
    const a = printed2 ? stricter(actionFor(policy, at, f, context, role, options.now), actionFor(policy, "terminal", f, context, role, options.now)) : actionFor(policy, at, f, context, role, options.now);
    const hidden = !!reader && actionFor(policy, reader.at, f, context, reader.role, options.now) !== "allow";
    return { f, a: hidden && a === "allow" ? "mask" : a, hidden };
  };
  const off2 = (at === "terminal" || at === "published") && policy.disabled?.length ? new Set(policy.disabled.filter(canDisableRule)) : void 0;
  const on = (x) => !off2 || !off2.has(ruleIdOf(x.f));
  const isSure = (f) => isSureCredential(f.class, f.rule);
  const byForm = (rule) => isSureCredential("secret", rule) && rule !== "secret.labelled";
  const read2 = (whole2) => {
    const documents = at === "terminal" ? context.within?.filter((w) => !w.rebuilt) : context.within;
    const around = whole2 === text2 && context.column === void 0 && documents?.length ? fromDocuments(documents, text2, context, policy) : void 0;
    const findings2 = scan(whole2, context, { policy });
    if (around) for (const f of around.found) findings2.push(f);
    const own = dropPersonalListed(whole2, findings2.map(judge).filter((x) => x.a !== "allow" && on(x)));
    const mark = context.above?.indexOf(AS_RELEASED) ?? -1;
    const { above: above2, ...rest } = context;
    const old = mark < 0 ? above2 : above2.slice(mark + 1) || void 0;
    const before = scan2(whole2, { ...rest, ...old !== void 0 ? { above: old } : {} }, { policy });
    if (around) for (const f of around.was) before.push(f);
    const was = before.map(judge).filter((x) => x.a !== "allow" && on(x));
    const sure2 = [];
    if (options.items) {
      for (const f of findings2) if (isSure(f)) sure2.push(f);
      for (const f of before) if (f.class === "secret" && byForm(f.rule)) sure2.push(f);
    }
    if (around) {
      const order = (a, b) => a.f.start - b.f.start || b.f.end - a.f.end;
      own.sort(order);
      was.sort(order);
      findings2.sort((a, b) => a.start - b.start || b.end - a.end);
    }
    const added = keptFromReleased(whole2, at, own, was).filter((x) => on(x) || x.from !== void 0 && byForm(x.from));
    const acted2 = added.length ? [...own, ...added].sort((a, b) => a.f.start - b.f.start || b.f.end - a.f.end) : own;
    if (added.length) findings2.push(...added.map((x) => x.f));
    return { ...contentsRead(whole2, at, context, findings2, acted2, around?.pages), sure: sure2 };
  };
  const inPlace = (before, body) => {
    const got = read2(before + body);
    const skip = before.length;
    const cut2 = (f) => ({ ...f, start: Math.max(0, f.start - skip), end: f.end - skip });
    return { findings: got.findings.filter((f) => f.end > skip).map(cut2), acted: got.acted.filter((x) => x.f.end > skip).map((x) => ({ ...x, f: cut2(x.f) })), sure: got.sure.filter((f) => f.end > skip).map(cut2) };
  };
  const above = options.before ? options.before.endsWith("\n") ? options.before : `${options.before}
` : void 0;
  const whole = (body) => {
    let { findings: findings2, acted: acted2, sure: sure2 } = above === void 0 ? read2(body) : inPlace(above, body);
    if (above !== void 0 && at !== "terminal") {
      const more = [read2(body), ...options.before.endsWith("\n") ? [inPlace(`${options.before}
`, body)] : []];
      findings2 = [...findings2, ...more.flatMap((m) => m.findings)].sort((a, b) => a.start - b.start || b.end - a.end);
      acted2 = [...acted2, ...more.flatMap((m) => m.acted)].sort((a, b) => a.f.start - b.f.start || b.f.end - a.f.end);
      sure2 = [...sure2, ...more.flatMap((m) => m.sure)];
    }
    return { findings: findings2, acted: acted2, sure: sure2 };
  };
  let { findings, acted, sure } = whole(text2);
  const opened = options.openers ? readOpeners(text2, acted, (other) => whole(other).acted, options.openers.cleared, options.before) : void 0;
  if (opened) acted = opened.acted;
  if (policy.siteRules?.length && at !== "ingest") {
    const added = siteSpans(text2, policy.siteRules, context.column).map((s) => ({ f: { ...s, site: true }, a: at === "fixture" ? "refuse" : "mask", hidden: true }));
    if (added.length) {
      for (const x of added) findings.push(x.f);
      acted = [...acted, ...added].sort((a, b) => a.f.start - b.f.start || b.f.end - a.f.end);
    }
  }
  const said = opened ? { ...opened.openers.length ? { openers: opened.openers } : {}, ...opened.cleared.length ? { cleared: opened.cleared } : {} } : {};
  const counts = emptyCounts();
  const hard = acted.filter((x) => x.a === "block" || x.a === "refuse").sort((a, b) => STRICTNESS[b.a] - STRICTNESS[a.a] || SEVERITY[b.f.class] - SEVERITY[a.f.class])[0];
  if (hard?.a === "refuse") return refuse(`a ${hard.f.class} item (rule ${hard.f.rule}) may not pass here`, findings);
  if (hard) return { text: `[BLOCKED:${hard.f.class}]`, action: "block", point: at, counts: { masked: {}, blocked: 1 }, findings, restore };
  const clusters = [];
  for (const x of acted) {
    const last = clusters[clusters.length - 1];
    if (last && x.f.start < last.end) {
      last.end = Math.max(last.end, x.f.end);
      last.members.push(x);
    } else clusters.push({ start: x.f.start, end: x.f.end, members: [x] });
  }
  let out = "";
  let from = 0;
  let used = "allow";
  let listedLine = -2;
  const leadOf = (c) => [...c.members].sort((a, b) => SEVERITY[b.f.class] - SEVERITY[a.f.class] || Number(isCodeTier(a.f.rule)) - Number(isCodeTier(b.f.rule)) || b.f.end - b.f.start - (a.f.end - a.f.start))[0];
  const items = [];
  const printed = [];
  const clear = /* @__PURE__ */ new Set();
  if (options.items && (at === "terminal" || at === "published")) {
    let masked = "";
    let last = 0;
    const marks = clusters.map((c) => {
      const lead = leadOf(c);
      const kind = placeholderKind(lead.f.kind);
      masked += text2.slice(last, c.start) + `[${lead.f.class.toUpperCase()}:${kind}]`;
      last = c.end;
      return { c, lead, kind };
    });
    const digest = itemDigest(masked + text2.slice(last), marks.map(({ c, lead }) => [c.start, c.end, ruleIdOf(lead.f)]));
    const approved = new Map((options.items.approved ?? []).map((a) => [a.item, a]));
    const credential = new Uint8Array(sure.length ? text2.length : 0);
    for (const f of sure) credential.fill(1, f.start, f.end);
    const approvable = (c) => c.members.every((m) => m.page) || !c.members.some((m) => !m.page && !m.f.site && isSure(m.f)) && !credential.subarray(c.start, c.end).includes(1);
    let line2 = 1;
    let next = text2.indexOf("\n");
    marks.forEach(({ c, lead, kind }, n3) => {
      while (next >= 0 && next < c.start) {
        line2++;
        next = text2.indexOf("\n", next + 1);
      }
      const rule = ruleIdOf(lead.f);
      const id = itemId(digest, line2, c.start, c.end, rule);
      const may = approvable(c);
      const two = may ? approved.get(id) : void 0;
      if (two) {
        clear.add(n3);
        printed.push({ item: id, line: line2, start: c.start, end: c.end, by_writer: two.by_writer, by_publisher: two.by_publisher });
        return;
      }
      const opener = lead.f.class === "secret" ? opened?.byLine.get(line2 - 1) : void 0;
      items.push({ id, line: line2, start: c.start, end: c.end, class: lead.f.class, kind, rule: ruleNamed(policy, rule), approvable: may, ...opener ? { opener } : {} });
    });
  }
  for (const [index, c] of clusters.entries()) {
    if (clear.has(index)) continue;
    const lead = leadOf(c);
    const cls = lead.f.class;
    const kind = placeholderKind(lead.f.kind);
    const counted = c.members.some((m) => m.page && m.f.start === c.start && m.f.end === c.end) ? PAGE_KIND : kind;
    const tokenise = !!options.tokens && (at === "hosted" || at === "local") && !c.members.some((m) => m.hidden) && (c.members.every((m) => m.f.class === "personal") || c.members.every((m) => isCodeTier(m.f.rule)));
    out += text2.slice(from, c.start) + (tokenise ? options.tokens.tokenFor(kind, text2.slice(c.start, c.end), cls) : `[${cls.toUpperCase()}:${kind}]`);
    from = c.end;
    const byLine = counted === "listed";
    const line2 = byLine ? text2.lastIndexOf("\n", c.start) : -2;
    if (!byLine || line2 !== listedLine) bump(counts.masked, cls, counted, 1);
    if (byLine) listedLine = line2;
    used = tokenise ? "tokenise" : used === "tokenise" ? used : "mask";
  }
  return { text: out + text2.slice(from), action: used, point: at, counts, findings, restore, ...said, ...options.items && (at === "terminal" || at === "published") ? { items, printed } : {} };
}

// src/redact/node.ts
import fs5 from "node:fs";
import path6 from "node:path";
var POLICY_ENV = "NEXUS_REDACTION_POLICY";
var POLICY_FILE_NAME = "redaction.policy.json";
var MAX_BYTES = 1e6;
function readPolicy(file, name2, required) {
  let text2;
  try {
    const st = fs5.statSync(file);
    if (!st.isFile()) return { problem: `${name2} is not a file` };
    if (st.size > MAX_BYTES) return { problem: `${name2} is larger than 1 MB` };
    text2 = fs5.readFileSync(file, "utf8");
  } catch (e) {
    const code = e.code;
    if (code === "ENOENT" || code === "ENOTDIR") return required ? { problem: `${name2} does not exist` } : null;
    return { problem: `${name2} cannot be read (${code ?? "error"})` };
  }
  let doc2;
  try {
    doc2 = JSON.parse(text2);
  } catch {
    return { problem: `${name2} is not valid JSON` };
  }
  const problems = policyProblems(doc2);
  return problems.length ? { problem: `${name2}: ${problems.slice(0, 3).join("; ")}`, ...usesExtensions(doc2) ? { extended: true } : {} } : { file: doc2, path: file };
}
function loadPolicy(o) {
  const env = o.env ?? {};
  const named = env[POLICY_ENV]?.trim();
  const userPath = named ? path6.resolve(o.cwd ?? ".", named) : o.home ? path6.join(o.home, ".cortex", POLICY_FILE_NAME) : void 0;
  const user = userPath ? readPolicy(userPath, named ? `the file named by ${POLICY_ENV}` : "the user policy file", !!named) : null;
  const projectPath = o.cwd ? path6.join(o.cwd, ".cortex", POLICY_FILE_NAME) : void 0;
  const project = projectPath && (!userPath || path6.resolve(projectPath) !== path6.resolve(userPath)) ? readPolicy(projectPath, "the project policy file", false) : null;
  for (const r of [user, project]) if (r && "problem" in r) return { ...invalidPolicy(r.problem), ...r.extended ? { extended: true } : {}, files: [] };
  const u = user;
  const p = project;
  return { ...buildPolicy(u?.file, p?.file), files: [...u ? [u.path] : [], ...p ? [p.path] : []] };
}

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
var fieldsOf = (line2) => line2.split("|").map((f) => f.trim()).filter(Boolean);
var isHeaderField = (f) => wordsOf(f) <= 6 && (!/[.!?]$/.test(f) || /\b(?:no|rev)\.$/i.test(f)) && (LABEL.test(f) || /\d/.test(f));
function headerLines(lines) {
  const head = lines.map((l) => /^#{1,6}\s/.test(l));
  const field = lines.map((l, i) => !head[i] && fieldsOf(l).length > 0 && fieldsOf(l).every(isHeaderField));
  for (let i = 0; i < lines.length; i++) {
    if (!field[i]) continue;
    const run2 = [i];
    let j2 = i + 1;
    for (; j2 < lines.length && (field[j2] || !lines[j2]); j2++) if (field[j2]) run2.push(j2);
    const fields = run2.flatMap((k) => fieldsOf(lines[k]));
    if (fields.some((f) => DOCUMENT_NUMBER.test(f)) || fields.filter((f) => CONTROL.test(f)).length >= 2) {
      for (const k of run2) head[k] = true;
      let p = i - 1;
      while (p >= 0 && !lines[p]) p--;
      if (p >= 0 && wordsOf(lines[p]) <= 8 && !/[.!?:]$/.test(lines[p])) head[p] = true;
    }
    i = j2 - 1;
  }
  return head;
}
function sentencesOf(text2) {
  const flat = text2.replace(/\s+/g, " ");
  const lines = text2.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const head = headerLines(lines);
  const prose3 = [];
  let at = 0;
  lines.forEach((l, i) => {
    if (!l) return;
    const start = flat.indexOf(l, at);
    at = start + l.length;
    if (!head[i]) prose3.push([start, at]);
  });
  let from = 0;
  return flat.split(SENTENCE_BREAK).filter((s) => s.length > 20).map((s) => {
    const start = flat.indexOf(s, from);
    from = start + s.length;
    return { s, header: !prose3.some(([a, b]) => a < from && b > start) };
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
    if (isHeaderBlock(h.text) && hits.some((x, j2) => j2 > i && x.file === h.file && !isHeaderBlock(x.text) && proseOf[j2].length > 0)) continue;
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
    const j2 = JSON.parse(body);
    if (typeof j2?.error?.param === "string") named = j2.error.param;
  } catch {
  }
  const lower3 = body.toLowerCase();
  const hit = sent.filter((k) => k === named || new RegExp(`(^|[^a-z_])${k}([^a-z_]|$)`).test(lower3));
  return hit;
}
async function answer(query, hits, cfg, env = process.env, fetchFn = fetch, searched, guard2) {
  const base = extractiveAnswer(query, hits, searched);
  if (!hits.length || cfg?.provider !== "openai-compatible" || !cfg.baseUrl || !cfg.model) return base;
  const reads2 = answerReads(cfg);
  const max = reads2.maxContextChars;
  const cut2 = reads2.maxPassageChars;
  let used = 0;
  const ctx = [];
  const ignored = reads2.problems.length ? `${reads2.problems.join("; ")} (ignored)` : void 0;
  const set = answerSettings(cfg);
  if (set.problem) return { ...base, note: `the answer model is not used: ${set.problem}; showing the extracted passages` };
  const rg = guard2?.guarding ?? guarding(env);
  const g = { get policy() {
    return rg.policy;
  }, tally: new Tally() };
  const to = { url: cfg.baseUrl };
  const tokens = guard2?.mapBack ? createTokenMap() : void 0;
  const told = (a) => {
    const n3 = noticeOf(g);
    rg.tally.merge(g.tally);
    return n3 ? { ...a, redaction: n3 } : a;
  };
  const fallBack = (why) => told({ ...base, note: why });
  const question = forModel(g, to, query, {}, "query", guard2?.ownQuestion === false ? void 0 : tokens);
  if (question.refused) return fallBack(`the answer model is not used: ${question.refused}; showing the extracted passages`);
  if (question.blocked) return fallBack("the answer model is not used: the question itself may not be sent to it; showing the extracted passages");
  const sent = [];
  for (const h of hits) {
    const s = guard2?.storedFor?.(h) ?? h;
    const context = guard2?.contextFor?.(s) ?? hitContext(s);
    const source = sourceKey(s);
    const body = maskPassage(g, { model: to }, { heading: s.heading, text: s.text, ...guard2?.reader ? { reader: guard2.reader } : {} }, context, source, tokens);
    const cited = guardedCite(g, { model: to }, s, context, source, tokens);
    const head = cited ? cited.cite : `${maskPassage(g, { model: to }, { text: s.rel }, {}, source, tokens).text}${s.heading ? " \u203A " + body.heading : ""}`;
    if (body.refused) return fallBack(`the answer model is not used: ${body.refused}; showing the extracted passages`);
    if (body.blocked) continue;
    const block = `[${h.n}] ${head}
${cut2 === null ? body.text : body.text.slice(0, cut2)}`;
    if (used + block.length > max) break;
    ctx.push(block);
    sent.push(h);
    used += block.length;
  }
  if (!sent.length && g.tally.counts().blocked) return fallBack("no passage may be sent to the answer model (the redaction policy or a library marked sensitive); showing the extracted passages");
  try {
    const key2 = cfg.apiKeyEnv ? env[cfg.apiKeyEnv] : void 0;
    const url = cfg.baseUrl.replace(/\/+$/, "") + "/chat/completions";
    const messages = [
      { role: "system", content: "Answer the question using ONLY the numbered passages. Cite every claim as [n]. If the passages do not contain the answer, say so. Be brief." },
      { role: "user", content: `Passages:

${ctx.join("\n\n")}

Question: ${question.text}` }
    ];
    const names = [...set.temperature !== void 0 ? ["temperature"] : [], ...Object.keys(set.params)];
    const send = (withSettings) => fetchFn(url, {
      method: "POST",
      signal: AbortSignal.timeout(6e4),
      redirect: "error",
      // (a redirect is never followed: the passages go to the endpoint that was configured and judged private, never to the host it points to)
      headers: { "content-type": "application/json", ...key2 ? { authorization: `Bearer ${key2}` } : {} },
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
    if (!res.ok) return fallBack(`answer model returned HTTP ${res.status}; showing the extracted passages`);
    const body = await res.json();
    const text2 = body.choices?.[0]?.message?.content?.trim();
    const said = [retried, ignored].filter(Boolean).join("; ");
    return text2 ? told({ text: tokens ? tokens.restore(text2) : text2, mode: "model", sources: sources(sent), ...said ? { note: said } : {} }) : fallBack("answer model returned no text; showing the extracted passages");
  } catch (e) {
    return fallBack(`answer model unreachable (${whyUnreachable(e)}); showing the extracted passages`);
  }
}

// src/cite.ts
import path7 from "node:path";
var isPdf = (loc) => path7.extname(loc.src).toLowerCase() === ".pdf";
var pagesText = (loc) => `p.${loc.page}${loc.pageEnd !== void 0 && loc.page !== void 0 && loc.pageEnd > loc.page ? "-" + loc.pageEnd : ""}`;
function formatCite(rel, loc) {
  if (loc.pageSource === "pdf-copy" && loc.page !== void 0 && loc.sheet === void 0) return `${rel}, ${pagesText(loc)}${loc.pageApprox ? " approx." : ""} (PDF copy)`;
  if (loc.sheet !== void 0) return `${rel} \u203A ${loc.sheet}${loc.range ? "!" + loc.range : ""}`;
  if (isPdf(loc) && loc.page !== void 0) return `${rel}, p.${loc.page}${loc.pageEnd !== void 0 && loc.pageEnd > loc.page ? "-" + loc.pageEnd : ""}${loc.ocr ? " (OCR)" : ""}`;
  const trail = (loc.headingPath ?? []).filter(Boolean);
  return `${rel}${trail.length ? " \u203A " + trail.join(" \u203A ") : ""}${loc.page !== void 0 ? ` (p.${loc.page} approx.)` : ""}`;
}
function openAt(loc, copy) {
  const name2 = path7.basename(loc.src);
  if (copy !== void 0 && loc.pageSource === "pdf-copy" && loc.page !== void 0 && loc.sheet === void 0) return { path: copy, page: loc.page, kind: "pdf-copy", hint: `Open the PDF copy at page ${loc.page}${loc.pageEnd !== void 0 && loc.pageEnd > loc.page ? ` (the passage continues to page ${loc.pageEnd})` : ""}${loc.pageApprox ? " (the page is approximate)" : ""}`, original: loc.src };
  if (loc.sheet !== void 0) return { path: loc.src, sheet: loc.sheet, ...loc.range ? { range: loc.range } : {}, hint: `Open ${name2}, go to sheet "${loc.sheet}"${loc.range ? ` and select ${loc.range} (Ctrl+G / Go To)` : ""}.` };
  if (isPdf(loc) && loc.page !== void 0) return { path: loc.src, page: loc.page, hint: `Open ${name2} at page ${loc.page}${loc.pageEnd !== void 0 && loc.pageEnd > loc.page ? ` (the passage continues to page ${loc.pageEnd})` : ""}.` };
  const trail = (loc.headingPath ?? []).filter(Boolean);
  const last = trail[trail.length - 1];
  return { path: loc.src, ...loc.page !== void 0 ? { page: loc.page } : {}, hint: `Open ${name2}${last ? ` and find the heading "${last}"` : ""}${loc.page !== void 0 ? ` (around page ${loc.page}; page numbers in Word documents are approximate)` : ""}.` };
}

// src/releasedCarry.ts
var states = /* @__PURE__ */ new WeakMap();
var places2 = /* @__PURE__ */ new WeakMap();
var SEPARATOR3 = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
var CANON = { sure: "Passwords:", code: "Door codes:", weak: "Certificates:", listed: "**Secrets overview**" };
var KEYS2 = "API keys:";
var canon = (tier, line2) => tier === "sure" && keyLabel2(line2) ? KEYS2 : CANON[tier];
var isLabel = (lead) => lead !== void 0 && (lead === KEYS2 || Object.values(CANON).includes(lead));
var same3 = (a, b) => a.file === b.file && a.heading === b.heading && a.loc?.sheet === b.loc?.sheet;
var headed = (c) => (c.loc?.headingPath ?? (c.heading ? c.heading.split(" \u203A ") : [])).some((h) => headingLabel2(h) !== void 0);
function after3(before, text2, labelled3, following) {
  let { lead, closed, table, delimited } = before;
  const reach = new Set(before.reach);
  let block = before.block && { ...before.block };
  let section = before.section && { ...before.section };
  const lines = text2.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line2 = lines[i].replace(/\r$/, "");
    const t = line2.trim();
    if (!t) {
      if (block) block.blank = true;
      continue;
    }
    const next = () => lines.slice(i + 1, i + 6).find((l) => l.trim()) ?? following;
    const heading = /^(#{1,6})\s/.exec(t);
    if (heading) {
      lead = void 0;
      block = void 0;
      closed = void 0;
      reach.clear();
      table = void 0;
      delimited = void 0;
      section = void 0;
      continue;
    }
    const depth = setextDepth2(line2, lines[i + 1] ?? "");
    if (depth) {
      reach.clear();
      closed = void 0;
      section = void 0;
      const tier = headingLabel2(t);
      lead = tier ? canon(tier, t) : void 0;
      block = tier ? { level: 0 } : void 0;
      i++;
      continue;
    }
    if (t.startsWith("|")) {
      const follows2 = lines[i + 1] ?? "";
      if (follows2.includes("-") && SEPARATOR3.test(follows2)) {
        table = `${t}
${follows2.trim()}`;
      }
    } else table = void 0;
    if (delimited && !dataRow2(line2, delimited.sep, delimited.columns)) delimited = void 0;
    if (!delimited && !t.startsWith("|")) {
      const h = delimitedHeader2(line2);
      if (h && dataRow2(next(), h.sep, h.columns)) delimited = { line: t, ...h };
    }
    if (t.startsWith("|") && SEPARATOR3.test(t)) continue;
    if (labelled3 && !closed) {
      section ??= { level: 6 };
      closed = endsBlock2(section, line2, next) || void 0;
    }
    if (lead !== void 0 && block && endsBlock2(block, line2, next)) {
      if (isLabel(lead)) reach.add(lead);
      lead = void 0;
      block = void 0;
    }
    if (leadInLine2(t)) {
      const tier = leadLabel2(t);
      if (tier !== void 0) {
        if (isLabel(lead)) reach.add(lead);
        lead = tier === "personal" ? t : canon(tier, t);
        block = { level: 0 };
      }
    }
  }
  return { ...lead !== void 0 ? { lead, block } : {}, ...section ? { section } : {}, ...closed ? { closed } : {}, ...reach.size ? { reach: [...reach] } : {}, ...table !== void 0 ? { table } : {}, ...delimited ? { delimited } : {} };
}
var ENDED = ["zz zz zz zz zz zz zz zz zz: y", "qzq:"];
function shapeOf(b) {
  if (!b || b.list === void 0) return [];
  const word2 = b.named ? b.first || "x" : "x";
  return [`${b.list ? "- " : ""}${word2}${b.named ? `${" x".repeat(Math.max(0, (b.words ?? 2) - 1))}: y` : ""}`, ...b.blank ? [""] : []];
}
function aboveOf(chunks, chunk) {
  const first = chunk.text.split("\n", 3);
  const start = (first[0] ?? "").trim();
  const rows = start.startsWith("|") && !SEPARATOR3.test(first[1] ?? "");
  if (!rows && /^#{1,6}\s/.test(start)) return void 0;
  let place = places2.get(chunks);
  if (!place) places2.set(chunks, place = new Map(chunks.map((c, i) => [c, i])));
  const at = place.get(chunk);
  if (at === void 0 || at === 0 || !same3(chunks[at - 1], chunk)) return void 0;
  let memo4 = states.get(chunks);
  if (!memo4) states.set(chunks, memo4 = []);
  const labelled3 = headed(chunk);
  let from = at - 1;
  while (from > 0 && memo4[from] === void 0 && same3(chunks[from - 1], chunk)) from--;
  const following = (i) => chunks[i + 1].text.split("\n", 1)[0];
  let state = memo4[from] ?? after3({}, chunks[from].text, labelled3, following(from));
  memo4[from] = state;
  for (let i = from + 1; i < at; i++) memo4[i] = state = memo4[i] ?? after3(state, chunks[i].text, labelled3, following(i));
  const out = labelled3 ? state.closed ? [...ENDED] : shapeOf(state.section) : [];
  for (const label of state.reach ?? []) if (label !== state.lead) out.push(label, ...ENDED);
  if (state.lead !== void 0) out.push(state.lead, ...shapeOf(state.block));
  if (rows && state.table) out.push(state.table);
  if (!rows && state.delimited && dataRow2(start, state.delimited.sep, state.delimited.columns)) out.push(`${state.delimited.line}`);
  return out.length ? out.join("\n") : void 0;
}

// src/carry.ts
var ABOVE = Symbol.for("nexus-librarian.above");
var states2 = /* @__PURE__ */ new WeakMap();
var places3 = /* @__PURE__ */ new WeakMap();
var SEPARATOR4 = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
var CANON2 = { sure: "Passwords:", code: "Door codes:", weak: "Certificates:", listed: "**Secrets overview**" };
var KEYS3 = "API keys:";
var canon2 = (tier, line2) => tier === "sure" && keyLabel(line2) ? KEYS3 : CANON2[tier];
var isLabel2 = (lead) => lead !== void 0 && (lead === KEYS3 || Object.values(CANON2).includes(lead));
var same4 = (a, b) => a.file === b.file && a.heading === b.heading && a.loc?.sheet === b.loc?.sheet;
var headed2 = (c) => (c.loc?.headingPath ?? (c.heading ? c.heading.split(" \u203A ") : [])).some((h) => headingLabel(h) !== void 0);
function after4(before, text2, labelled3, following) {
  let { lead, closed, table, delimited } = before;
  const reach = new Set(before.reach);
  let block = before.block && { ...before.block };
  let section = before.section && { ...before.section };
  const lines = text2.split("\n");
  if (block) endsBlock(block, CUT, () => "");
  for (let i = 0; i < lines.length; i++) {
    const line2 = lines[i].replace(/\r$/, "");
    const t = line2.trim();
    if (!t) {
      if (block) block.blank = true;
      continue;
    }
    const next = () => lines.slice(i + 1, i + 6).find((l) => l.trim()) ?? following;
    const paragraph = () => {
      let e = i;
      while (e < lines.length && lines[e].trim()) e++;
      return lines.slice(i, e);
    };
    const heading = /^(#{1,6})\s/.exec(t);
    if (heading) {
      lead = void 0;
      block = void 0;
      closed = void 0;
      reach.clear();
      table = void 0;
      delimited = void 0;
      section = void 0;
      continue;
    }
    const depth = setextDepth(line2, lines[i + 1] ?? "");
    if (depth) {
      reach.clear();
      closed = void 0;
      section = void 0;
      const tier = headingLabel(t);
      lead = tier ? canon2(tier, t) : void 0;
      block = tier ? { level: 0 } : void 0;
      i++;
      continue;
    }
    if (t.startsWith("|")) {
      const follows2 = lines[i + 1] ?? "";
      if (follows2.includes("-") && SEPARATOR4.test(follows2)) {
        table = `${t}
${follows2.trim()}`;
      }
    } else table = void 0;
    if (delimited && !dataRow(line2, delimited.sep, delimited.columns)) delimited = void 0;
    if (!delimited && !t.startsWith("|")) {
      const h = delimitedHeader(line2);
      if (h && dataRow(next(), h.sep, h.columns)) delimited = { line: t, ...h };
    }
    if (t.startsWith("|") && SEPARATOR4.test(t)) continue;
    if (labelled3 && !closed) {
      section ??= { level: 6 };
      closed = endsBlock(section, line2, next) || void 0;
    }
    if (lead !== void 0 && block && endsBlock(block, line2, next, paragraph)) {
      if (isLabel2(lead)) reach.add(lead);
      lead = void 0;
      block = void 0;
    }
    if (leadInLine(t)) {
      const tier = leadLabel(t);
      if (tier !== void 0) {
        if (isLabel2(lead)) reach.add(lead);
        lead = tier === "personal" ? t : canon2(tier, t);
        block = { level: 0 };
      }
    }
  }
  return { ...lead !== void 0 ? { lead, block } : {}, ...section ? { section } : {}, ...closed ? { closed } : {}, ...reach.size ? { reach: [...reach] } : {}, ...table !== void 0 ? { table } : {}, ...delimited ? { delimited } : {} };
}
var ENDED2 = ["zz zz zz zz zz zz zz zz zz: y", "qzq:"];
function shapeOf2(b) {
  if (!b || b.list === void 0) return [];
  const word2 = b.named ? b.first || "x" : "x";
  return [`${b.list ? "- " : ""}${word2}${b.named ? `${" x".repeat(Math.max(0, (b.words ?? 2) - 1))}: y` : ""}`, ...b.blank ? [""] : []];
}
function leadShapeOf(b) {
  if (!b) return [];
  const blank = b.grouped ? [] : [CUT];
  if (!b.seen) return blank;
  const entry2 = b.list === void 0 ? ["x / y"] : shapeOf2({ ...b, blank: false });
  return [...b.spaced && !b.tight ? [""] : [], ...entry2, ...blank];
}
function aboveOf2(chunks, chunk) {
  const now = carriedOf(chunks, chunk);
  const was = aboveOf(chunks, chunk);
  return now === was ? now : `${now ?? ""}${AS_RELEASED}${was ?? ""}`;
}
function carriedOf(chunks, chunk) {
  const first = chunk.text.split("\n", 3);
  const start = (first[0] ?? "").trim();
  const rows = start.startsWith("|") && !SEPARATOR4.test(first[1] ?? "");
  if (!rows && /^#{1,6}\s/.test(start)) return void 0;
  let place = places3.get(chunks);
  if (!place) places3.set(chunks, place = new Map(chunks.map((c, i) => [c, i])));
  const at = place.get(chunk);
  if (at === void 0 || at === 0 || !same4(chunks[at - 1], chunk)) return void 0;
  let memo4 = states2.get(chunks);
  if (!memo4) states2.set(chunks, memo4 = []);
  const labelled3 = headed2(chunk);
  let from = at - 1;
  while (from > 0 && memo4[from] === void 0 && same4(chunks[from - 1], chunk)) from--;
  const following = (i) => chunks[i + 1].text.split("\n", 1)[0];
  let state = memo4[from] ?? after4({}, chunks[from].text, labelled3, following(from));
  memo4[from] = state;
  for (let i = from + 1; i < at; i++) memo4[i] = state = memo4[i] ?? after4(state, chunks[i].text, labelled3, following(i));
  const out = labelled3 ? state.closed ? [...ENDED2] : shapeOf2(state.section) : [];
  for (const label of state.reach ?? []) if (label !== state.lead) out.push(label, ...ENDED2);
  if (state.lead !== void 0) out.push(state.lead, ...leadShapeOf(state.block));
  if (rows && state.table) out.push(state.table);
  if (!rows && state.delimited && dataRow(start, state.delimited.sep, state.delimited.columns)) out.push(`${state.delimited.line}`);
  return out.length ? out.join("\n") : void 0;
}

// src/wholeDocument.ts
import crypto3 from "node:crypto";
import fs6 from "node:fs";
import path8 from "node:path";
var WHOLE = Symbol.for("nexus-librarian.whole");
var doc = (text2) => {
  let sha;
  return { text: text2, toJSON: () => ({ sha: sha ??= crypto3.createHash("sha1").update(text2).digest("hex") }) };
};
var libraries = /* @__PURE__ */ new WeakMap();
function onDisk(file) {
  try {
    const raw = fs6.readFileSync(file, "utf8");
    const ext = path8.extname(file).toLowerCase();
    return (ext === ".html" || ext === ".htm" ? stripHtml(raw) : raw).replace(/\r\n/g, "\n");
  } catch {
    return void 0;
  }
}
function read(passages) {
  const out = /* @__PURE__ */ new Map();
  const file = onDisk(passages[0].file);
  if (file !== void 0 && passages.length === 1 && file.trim() === passages[0].text) return out;
  const froms = /* @__PURE__ */ new Map();
  let complete = file !== void 0;
  if (file !== void 0) {
    const starts = [0];
    for (let i = file.indexOf("\n"); i >= 0; i = file.indexOf("\n", i + 1)) starts.push(i + 1);
    for (const c of passages) {
      const from = starts[c.start - 1] ?? 0;
      froms.set(c, from);
      if (complete && !file.slice(from, from + 2 * c.text.length + 4096).includes(c.text)) complete = false;
    }
    const whole = doc(file);
    for (const c of passages) out.set(c, [{ document: whole, from: froms.get(c) }]);
  }
  if (!complete && passages.length > 1) {
    const together = doc(passages.map((c) => c.text).join("\n\n"));
    let at = 0;
    for (const c of passages) {
      const have = out.get(c);
      const own = { document: together, from: at, rebuilt: true };
      if (have) have.push(own);
      else out.set(c, [own]);
      at += c.text.length + 2;
    }
  }
  return out;
}
function withinOf(chunks, chunk) {
  let files = libraries.get(chunks);
  if (!files) {
    libraries.set(chunks, files = /* @__PURE__ */ new Map());
    for (const c of chunks) {
      const f2 = files.get(c.file);
      if (f2) f2.passages.push(c);
      else files.set(c.file, { passages: [c] });
    }
  }
  const f = files.get(chunk.file);
  if (!f) return void 0;
  return (f.read ??= read(f.passages)).get(chunk);
}

// src/redaction.ts
var off = false;
var kept;
function policyOf(env, cwd) {
  const home = env.CORTEX_HOME || env.HOME || os3.homedir();
  const named = env["NEXUS_REDACTION_POLICY"]?.trim() || "";
  const key2 = `${home}\0${cwd}\0${named}`;
  const stamp = [named ? path9.resolve(cwd, named) : path9.join(home, ".cortex", "redaction.policy.json"), path9.join(cwd, ".cortex", "redaction.policy.json")].map((f) => {
    try {
      const s = fs7.statSync(f);
      return `${s.mtimeMs}:${s.ctimeMs}:${s.size}`;
    } catch (e) {
      return e.code ?? "-";
    }
  }).join("|");
  const have = (kept ??= /* @__PURE__ */ new Map()).get(key2);
  if (have && have.stamp === stamp) return have.policy;
  const policy = loadPolicy({ home, cwd, env });
  if (kept.size >= 50) kept.clear();
  kept.set(key2, { stamp, policy });
  return policy;
}
function guarding(env = process.env, cwd = process.cwd()) {
  let policy;
  return { get policy() {
    return off ? defaultPolicy() : policy ??= policyOf(env, cwd);
  }, tally: new Tally() };
}
var run = (g, point, destination, role, text2, context, source, tokens, reader, before) => {
  if (off) return { text: text2, action: "allow", point: "local", counts: { masked: {}, blocked: 0 }, findings: [], restore: (a) => a };
  const r = guard(text2, g.page?.printed ? "published" : point, destination, role, context, { ...g.page ? { items: { approved: g.page.approved } } : {}, policy: g.policy, ...before ? { before } : {}, ...tokens ? { tokens } : {}, ...reader ? { reader: { point: reader.point, ...reader.role !== void 0 ? { role: reader.role } : {} } } : {}, ...g.openers ? { openers: { cleared: g.openers.cleared } } : {} });
  if (g.page && r.items) {
    g.page.items = r.items;
    g.page.unmasked = r.printed;
  }
  if (g.openers) {
    if (r.openers) g.openers.found = r.openers;
    if (r.cleared) g.openers.lifted = r.cleared;
  }
  g.tally.add(source, r.counts);
  return r;
};
function forModel(g, destination, text2, context, source, tokens, reader) {
  const { librarySensitive, ...rest } = context;
  const within3 = destination.inProcess === true || isPrivateEndpoint(destination.url);
  const r = run(g, "model", destination, void 0, text2, librarySensitive && !within3 ? context : rest, source, tokens, reader);
  if (r.action === "refuse") return { text: "", refused: r.reason ?? "the redaction policy refuses this request" };
  if (r.action === "block") return { text: "", blocked: true };
  return { text: r.text };
}
var cleanStrings = /* @__PURE__ */ new WeakMap();
var cleanOf = (policy) => {
  let c = cleanStrings.get(policy);
  if (!c) cleanStrings.set(policy, c = /* @__PURE__ */ new Set());
  return c;
};
var cleanId = (reader, text2) => `${reader.point}\0${reader.role ?? ""}\0${text2}`;
var passed = /* @__PURE__ */ new WeakMap();
var PASSED_KEPT = 5e3;
function alreadyMasked(g, reader, text2) {
  if (!off) {
    let kept3 = passed.get(g.policy);
    if (!kept3) passed.set(g.policy, kept3 = /* @__PURE__ */ new Set());
    if (kept3.size >= PASSED_KEPT) kept3.delete(kept3.values().next().value);
    kept3.add(cleanId(reader, text2));
  }
  return text2;
}
function composed(g, reader, text2) {
  if (!off) {
    const clean = cleanOf(g.policy);
    if (clean.size >= 2e4) clean.clear();
    clean.add(cleanId(reader, text2));
  }
  return text2;
}
function guardPrinted(g, reader, text2, parts = []) {
  const aside = [...new Set(parts)].filter((p) => p.length > 1).sort((a, b) => b.length - a.length);
  return text2.split("\n").map((line2) => {
    const taken = [];
    let shown2 = line2;
    for (const p of aside) if (shown2.includes(p)) {
      shown2 = shown2.split(p).join(`\uE000${taken.length}\uE001`);
      taken.push(p);
    }
    const safe = forReader(g, reader, shown2) ?? "[WITHHELD]";
    return taken.length ? safe.replace(/\uE000(\d+)\uE001/g, (m, i) => taken[Number(i)] ?? m) : safe;
  }).join("\n");
}
function forReader(g, reader, text2, context = {}, source = "output", before) {
  let clean;
  let id = "";
  if (!off && !before && !Object.keys(context).length) {
    clean = cleanOf(g.policy);
    id = cleanId(reader, text2);
    if (clean.has(id) || passed.get(g.policy)?.has(id)) return text2;
    if (text2.length > 200) clean = void 0;
  }
  const r = run(g, reader.point, void 0, reader.role, text2, context, source, void 0, void 0, before);
  if (clean && r.action === "allow" && !r.findings.length) {
    if (clean.size >= 2e4) clean.clear();
    clean.add(id);
  }
  return r.action === "block" || r.action === "refuse" ? null : r.text;
}
function redactStrings(value, g, reader, source = "out") {
  if (typeof value === "string") return forReader(g, reader, value, {}, `${source}:${value.length}`) ?? "[WITHHELD]";
  if (Array.isArray(value)) return value.map((v, i) => redactStrings(v, g, reader, `${source}.${i}`));
  if (!value || typeof value !== "object") return value;
  const out = { ...value };
  for (const [k, v] of Object.entries(out)) out[k] = redactStrings(v, g, reader, `${source}.${k}`);
  return out;
}
function maskedSpans(g, reader, text2, context = {}) {
  if (off || !text2) return [];
  const r = guard(text2, reader.point, void 0, reader.role, context, { policy: g.policy });
  if (r.action === "refuse") return [{ start: 0, end: text2.length, value: text2, class: "secret", kind: "withheld" }];
  return r.findings.filter((f) => f.released === true || f.site === true || actionFor(g.policy, reader.point, f, context, reader.role) !== "allow").map((f) => ({ start: f.start, end: f.end, value: text2.slice(f.start, f.end), class: f.class, kind: f.kind }));
}
function fieldLabels(cfg, corpus) {
  const fields = corpus ? resolveMetadata(cfg, corpus)?.fields : void 0;
  return (name2) => fields?.find((f) => f.name === name2)?.labels ?? [];
}
function headerOf(g, field, labels) {
  const names = [field, field.replace(/_/g, " "), ...labels(field)].map(normalizeHeader);
  const columns2 = new Set(g.policy.labels.flatMap((l) => l.match.column === void 0 ? [] : [l.match.column].flat()).map(normalizeHeader));
  const declared = names.filter((h) => columns2.has(h) || !!headerClass(h));
  return declared.find((h) => headerClass(h)?.rule !== "secret.code") ?? declared[0] ?? normalizeHeader(field);
}
function guardMeta(meta, g, reader, labels, context, source) {
  const value = (field, v) => forReader(g, reader, v, { ...context, column: headerOf(g, field, labels) }, `${source}:meta.${field}`) ?? "[WITHHELD]";
  return Object.fromEntries(Object.entries(meta).map(([k, v]) => [
    k,
    k === "provenance" || k === "placeholders" || k === "patternMiss" ? v : k === "raw" && v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([f, x]) => [f, value(f, x)])) : typeof v === "string" ? value(k, v) : v
  ]));
}
function guardDocuments(rows, cfg, g, reader) {
  if (off) return [...rows];
  const labels = /* @__PURE__ */ new Map();
  const of = (id) => {
    let l = labels.get(id);
    if (!l) labels.set(id, l = fieldLabels(cfg, cfg.corpora.find((c) => c.id === id)));
    return l;
  };
  return redactStrings(rows.map((r, i) => r.meta ? { ...r, meta: guardMeta(r.meta, g, reader, of(r.corpus), { library: r.corpus }, `documents.${i}`) } : r), g, reader, "documents");
}
function policyInForce(env = process.env, cwd = process.cwd()) {
  const home = env.CORTEX_HOME || env.HOME || os3.homedir();
  const p = loadPolicy({ home, cwd, env });
  const project = path9.resolve(cwd, ".cortex", "redaction.policy.json");
  const files = p.files.map((f) => path9.resolve(f));
  const user = files.find((f) => f !== project || p.projectRevision === void 0);
  return { policy: user ?? "built in", revision: p.revision, rules: p.rules, ...p.projectRevision !== void 0 ? { projectFile: project, projectRevision: p.projectRevision } : {}, ...p.invalid !== void 0 ? { problem: p.invalid } : {} };
}
var formatPolicyInForce = (p) => p.problem !== void 0 ? `redaction policy: NOT USABLE (${p.problem}): nothing is sent to a hosted model or returned to an agent until it is fixed; rule set ${p.rules}` : `redaction policy: ${p.policy}${p.revision === null ? "" : `, revision ${p.revision}`}${p.projectFile ? `; tightened by the project file ${p.projectFile}, revision ${p.projectRevision}` : ""}; rule set ${p.rules}`;
function hiddenLibraries(cfg, reader) {
  return new Set(reader.point === "agent" ? cfg.corpora.filter((c) => c.sensitive === true).map((c) => c.id) : []);
}
function withoutFolders(text2, cfg, hidden) {
  const folders = cfg.corpora.filter((c) => hidden.has(c.id)).flatMap((c) => [c.root, ...c.paths]).filter((x) => typeof x === "string" && x.length > 3).sort((a, b) => b.length - a.length);
  return folders.reduce((t, f) => t.split(f).join("<sensitive library>"), text2);
}
var sourceKey = (h) => `${h.corpus}|${h.rel}|${h.start}`;
function passageContext(p) {
  const headings = p.headingPath ?? (p.heading ? p.heading.split(" \u203A ") : []);
  return { library: p.library, path: p.path, ...headings.length ? { headings } : {}, ...p.department ? { department: p.department } : {}, ...p.documentClass ? { documentClass: p.documentClass } : {}, ...p.sensitive === true ? { librarySensitive: true } : {}, ...p.above !== void 0 ? { above: p.above } : {}, ...p.within !== void 0 ? { within: p.within } : {} };
}
function hitContext(h, corpus) {
  const of = h[WHOLE];
  const within3 = off || !of ? void 0 : withinOf(of.chunks, of.chunk);
  return passageContext({ library: h.corpus, path: h.rel, heading: h.heading, ...h.loc?.headingPath ? { headingPath: h.loc.headingPath } : {}, ...h.meta?.department ? { department: h.meta.department } : {}, ...h.meta?.class ? { documentClass: h.meta.class } : {}, ...corpus?.sensitive === true ? { sensitive: true } : {}, ...h[ABOVE] !== void 0 ? { above: h[ABOVE] } : {}, ...within3 ? { within: within3 } : {} });
}
var beside = ({ headings: _h, above: _a, within: _w, ...c }) => c;
function maskPassage(g, who, passage, context, source, tokens) {
  let blocked;
  let refused;
  const one = (text3, c, before) => {
    if ("model" in who) {
      const r2 = forModel(g, who.model, text3, c, source, tokens, passage.reader);
      refused ??= r2.refused;
      blocked ||= r2.blocked;
      return r2.text;
    }
    const r = forReader(g, who, text3, c, source, before);
    if (r === null) {
      blocked = true;
      return "";
    }
    return r;
  };
  const text2 = one(passage.text, context, passage.before);
  const heading = passage.heading ? passage.heading.split(" \u203A ").map((part) => one(part, beside(context))).join(" \u203A ") : "";
  return { heading, text: text2, ...blocked ? { blocked } : {}, ...refused !== void 0 ? { refused } : {} };
}
var READERS = ["agent", "terminal", "person"];
function policyWhy(policy, problems) {
  const named = problems.slice(0, 3).map((p) => {
    if (p === "the file is not a JSON object") return "policy is not an object";
    const extra = /^the file has a field that is not part of the schema \(allowed: (.*)\)$/.exec(p);
    if (!extra) return `policy.${p}`;
    const allowed = extra[1].split(", ");
    const names = Object.keys(policy).filter((k) => !allowed.includes(k) && /^[$A-Za-z_][\w$-]{0,40}$/.test(k)).slice(0, 3);
    return `${names.length ? names.map((k) => `policy.${k}`).join(", ") : "a field of the policy"} is not part of the schema (allowed: ${extra[1]})`;
  });
  return named.join("; ") + (problems.length > 3 ? `; and ${problems.length - 3} more` : "");
}
function clearancesOf(given) {
  if (given === void 0) return { cleared: [] };
  if (!Array.isArray(given)) return { cleared: [], problem: "cleared must be a list of { opener, by }" };
  const out = [];
  for (const [i, c] of given.entries()) {
    const o = c ?? {};
    if (typeof o.opener !== "string" || !o.opener.trim()) return { cleared: [], problem: `cleared[${i}].opener must be the id of an opener` };
    if (typeof o.by !== "string" || !/[\p{L}\p{N}]/u.test(o.by.replace(new RegExp("\\p{Default_Ignorable_Code_Point}", "gu"), ""))) return { cleared: [], problem: `cleared[${i}].by must be the name of the person who cleared it (at least one letter or digit)` };
    out.push({ opener: o.opener, by: o.by.trim() });
  }
  return { cleared: out };
}
function redactText(text2, options) {
  const { reader, context } = options;
  let policy = options.policy;
  let given;
  let approved;
  if (policy && typeof policy === "object" && ("cleared" in policy || "approved" in policy)) {
    const { cleared: c, approved: a, ...rest } = policy;
    if ("cleared" in policy) given = c ?? null;
    if ("approved" in policy) approved = a ?? null;
    policy = Object.keys(rest).length ? rest : void 0;
  }
  const clearances = clearancesOf(given);
  const person = reader?.point === "terminal";
  const approvals = readApprovals(approved);
  if (!READERS.includes(reader?.point)) {
    const given2 = reader?.point;
    throw new TypeError(`redactText: reader.point: ${typeof given2 === "string" && /^[\w-]{1,40}$/.test(given2) ? `"${given2}"` : "the value given"} is not one of ${READERS.join(", ")}`);
  }
  const problems = [...clearances.problem ? [clearances.problem] : [], ...policy === void 0 ? [] : policyProblems(policy)];
  const g = policy === void 0 && !problems.length ? guarding() : { policy: problems.length ? invalidPolicy(problems[0]) : buildPolicy(policy), tally: new Tally() };
  g.openers = { cleared: problems.length ? [] : clearances.cleared };
  const usable = !problems.length && g.policy.invalid === void 0;
  if (person && (options.items === true || options.publish === true || approved !== void 0)) g.page = { printed: options.publish === true || approved !== void 0, approved: usable ? approvals.usable : [] };
  const m = maskPassage(g, reader, { text: text2, ...context?.before ? { before: context.before } : {} }, passageContext({ library: "", path: context?.fileName ?? "", ...context?.heading ? { heading: context.heading } : {} }), "redactText");
  let redaction = noticeOf(g);
  const unapplied = clearances.cleared.length && (m.blocked || problems.length) ? m.blocked ? "withheld" : "policy_not_usable" : void 0;
  const found = m.blocked ? void 0 : g.openers.found;
  const lifted = unapplied ? clearances.cleared.map((c) => ({ opener: c.opener, by: c.by, lifted: 0, applied: false, reason: unapplied })) : g.openers.lifted;
  if (found || lifted) {
    const counts = g.tally.counts();
    const sentences = (found ?? []).filter((o) => o.kind === "sentence");
    const listed = counts.masked.secret?.["listed"] ?? 0;
    const one = sentences.length === 1 && listed > 0 && sentences[0].masks >= listed ? sentences[0] : void 0;
    const said = [
      redaction?.sentence,
      one ? `${listed} ${listed === 1 ? "line was" : "lines were"} masked because line ${one.line} reads like the start of a password list.` : void 0,
      ...(lifted ?? []).filter((c) => c.lifted).map((c) => `${c.lifted} ${c.lifted === 1 ? "line is" : "lines are"} shown because ${c.by} cleared a lead-in.`),
      lifted?.some((c) => c.reason === "not_reported") ? "A clearance was not applied because the text changed or is another text." : void 0,
      lifted?.some((c) => c.reason === "not_a_sentence") ? "A clearance was not applied because a label or a heading cannot be cleared." : void 0,
      unapplied ? "A clearance was not applied." : void 0
    ].filter(Boolean).join(" ");
    redaction = { policyRevision: g.policy.revision, rulesVersion: RULES_VERSION, masked: counts.masked, blocked: counts.blocked, ...redaction, sentence: said, ...found ? { openers: found } : {}, ...lifted ? { cleared: lifted } : {} };
  }
  if (problems.length) {
    const why = `the redaction policy cannot be used (${policyWhy(policy ?? {}, problems)})`;
    const counts = g.tally.counts();
    const sentence = m.blocked ? `The text is withheld: ${why}.${unapplied ? " A clearance was not applied." : ""}` : `${redaction ? `${redaction.sentence} ` : ""}Note: ${why}; the built-in rules were applied.`;
    redaction = { policyRevision: null, rulesVersion: RULES_VERSION, masked: counts.masked, blocked: counts.blocked, ...redaction, sentence, problem: why };
  }
  if (!problems.length && g.policy.extended && g.policy.invalid !== void 0) {
    const why = `the redaction policy cannot be used (${g.policy.invalid})`;
    const counts = g.tally.counts();
    redaction = { policyRevision: null, rulesVersion: RULES_VERSION, masked: counts.masked, blocked: counts.blocked, ...redaction, sentence: redaction?.sentence ?? `Note: ${why}; the built-in rules were applied.`, problem: why };
  }
  const items = person && options.items === true ? m.blocked ? [] : g.page?.items ?? [] : void 0;
  let result;
  if (approved !== void 0) {
    const printed = m.blocked ? [] : g.page?.unmasked ?? [];
    const done = new Set(printed.map((p) => p.item));
    const why = !person ? "not_a_person" : m.blocked ? "withheld" : !usable ? "policy_not_usable" : void 0;
    const sure = new Set((g.page?.items ?? []).filter((i) => !i.approvable).map((i) => i.id));
    const rest = approvals.usable.filter((a) => !done.has(a.item)).map((a) => ({ item: a.item, reason: why ?? (sure.has(a.item) ? "not_approvable" : "unknown_item") }));
    result = { printed, notApplied: [...approvals.notApplied, ...rest] };
  }
  return { text: m.blocked ? "" : m.text, ...redaction ? { redaction } : {}, ...items ? { items } : {}, ...result ? { approvals: result } : {} };
}
function handed(policy) {
  const problems = policyProblems(policy);
  return problems.length ? { why: policyWhy(policy, problems) } : { policy: buildPolicy(policy) };
}
function listRedactionRules(policy) {
  if (policy === void 0) return listRules(guarding().policy);
  const h = handed(policy);
  if ("why" in h) throw new TypeError(`listRedactionRules: the redaction policy cannot be used (${h.why})`);
  return listRules(h.policy);
}
function testRedactionRule(rule, text2, options = {}) {
  const problem = siteRuleProblem(rule);
  if (problem) return { refused: problem };
  const base = options.policy ?? { schema: "nexus.redaction-policy/1", revision: 0 };
  const before = handed(base);
  if ("why" in before) return { refused: `the policy cannot be used (${before.why})` };
  const others = (base.site_rules ?? []).filter((r) => r.id !== rule.id);
  const after5 = handed({ ...base, site_rules: [...others, rule] });
  if ("why" in after5) return { refused: after5.why };
  const run2 = (policy) => guard(text2, "published", void 0, void 0, {}, { policy, items: {} }).items ?? [];
  const covered = new Uint8Array(text2.length);
  for (const i of run2(buildPolicy({ ...base, site_rules: others }))) covered.fill(1, i.start, i.end);
  return { items: run2(after5.policy).filter((i) => covered.subarray(i.start, i.end).includes(0)) };
}
function guardedCite(g, who, h, context, source, tokens) {
  if (h.cite === void 0 || !h.loc) return void 0;
  const part = (text2) => maskPassage(g, who, { text: text2 }, beside(context), source, tokens).text || "[WITHHELD]";
  const rel = part(h.rel);
  const loc = { ...h.loc, ...h.loc.headingPath ? { headingPath: h.loc.headingPath.map(part) } : {}, ...h.loc.sheet !== void 0 ? { sheet: part(h.loc.sheet) } : {} };
  return { cite: formatCite(rel, loc), rel, loc };
}
function guardHit(h, g, reader, corpus, labels = () => []) {
  if (off) return h;
  const context = hitContext(h, corpus);
  const source = sourceKey(h);
  const m = maskPassage(g, reader, { heading: h.heading, text: h.text }, context, source);
  if (m.blocked) return null;
  const cited = guardedCite(g, reader, h, context, source);
  const cite = cited ? composed(g, reader, cited.cite) : h.cite;
  let open = h.open ? redactStrings(h.open, g, reader, source) : void 0;
  if (open && cited) {
    const hint = openAt(cited.loc).hint;
    if (openAt(h.loc).hint === h.open.hint) open = { ...open, hint: composed(g, reader, hint) };
  }
  const kept3 = (v) => typeof v === "string" ? alreadyMasked(g, reader, v) : v && typeof v === "object" ? (Object.values(v).forEach(kept3), v) : v;
  const meta = h.meta ? guardMeta(h.meta, g, reader, labels, context, source) : void 0;
  if (meta) {
    for (const [k, v] of Object.entries(meta)) if (k !== "provenance" && k !== "placeholders" && k !== "patternMiss") kept3(v);
  }
  return { ...h, text: kept3(m.text), heading: h.heading ? kept3(m.heading) : h.heading, ...cite !== void 0 ? { cite } : {}, ...h.loc && cited ? { loc: { ...h.loc, ...cited.loc.headingPath ? { headingPath: cited.loc.headingPath } : {} } } : {}, ...open ? { open } : {}, ...meta ? { meta } : {} };
}
var noticeOf = (g) => {
  const counts = g.tally.counts();
  return isQuiet(counts) ? void 0 : notice(counts, g.policy);
};
var withheldSentence = (g) => g.policy.invalid !== void 0 ? `The passages found are withheld: the redaction policy cannot be used (${g.policy.invalid}).` : "The passages found are withheld from this reader (a library marked sensitive, or the redaction policy): an agent does not get them; a person gets them from the nexus-librarian command line.";

// src/embed/localEmbedder.ts
import fs8 from "node:fs";
import path10 from "node:path";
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
    const f = path10.join(path10.dirname(fileURLToPath2(fromUrl)), "embedWorker.js");
    return fs8.statSync(f).isFile() ? f : null;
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
        if (job.state === "queued") this.queue = this.queue.filter((j2) => j2 !== job);
        else job.state = "abandoned";
        const loading = !track.info && track.loadStart !== null;
        const soFar = loading ? Math.round((Date.now() - track.loadStart) / 100) / 10 : 0;
        const stillLoading = coldWaitMs === void 0 ? `the ${track.kind} model is still loading (${soFar} s so far); it keeps loading and the next question will find it ready` : `the ${track.kind} model had not finished loading after ${Math.max(soFar, Math.round(wait / 100) / 10)} s; ${Math.round(coldWaitMs / 100) / 10} s is the longest this run waits for it (${LOAD_WAIT_ENV} changes the limit)`;
        reject(new LocalEmbedError("timeout", loading || behindLoad ? stillLoading : `the local ${track.kind === "reranking" ? "reranker" : "embedder"} did not answer within ${Math.round(wait / 100) / 10} s`));
      }, wait) };
      if (priority === "query") {
        const at = this.queue.findIndex((j2) => j2.priority === "index");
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
    for (const j2 of this.queue.splice(0)) {
      clearTimeout(j2.timer);
      j2.reject(stopped());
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
  const key2 = JSON.stringify([init.modelDir, init.modelFile, init.threads, init.runtimeDir ?? "", init.runtimeFrom ?? "", init.backendModule ?? "", o.workerFile === void 0 ? "" : String(o.workerFile)]);
  const store = o.backend ? byFactory.get(o.backend) ?? byFactory.set(o.backend, /* @__PURE__ */ new Map()).get(o.backend) : registry;
  const hit = store.get(key2);
  if (hit && !hit.isClosed) {
    if (o.owner) hit.owners.add(o.owner);
    return hit;
  }
  const file = o.backend ? null : o.workerFile === void 0 ? defaultEmbedWorkerFile() : o.workerFile;
  disableRuntimeTelemetry();
  const make = (onExit) => file ? new WorkerTransport(file, init, onExit) : new InlineTransport(init, o.backend);
  const em = new LocalEmbedder(init, make, file ? "worker" : "inline");
  store.set(key2, em);
  live.add(em);
  workerOf.set(em, o.workerFile === void 0 ? "" : String(o.workerFile));
  em.onClosed = () => {
    live.delete(em);
    if (store.get(key2) === em) store.delete(key2);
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
import path11 from "node:path";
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
var ENV_NAME4 = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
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
  if (b.apiKeyEnv !== void 0 && (typeof b.apiKeyEnv !== "string" || !ENV_NAME4.test(b.apiKeyEnv))) return bad2("apiKeyEnv must be the NAME of an environment variable (the key itself must never be written in a configuration file)");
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
    if (!path11.isAbsolute(b.modelDir)) return bad2("modelDir must be an absolute path");
    if (b.runtimeDir !== void 0 && (typeof b.runtimeDir !== "string" || !path11.isAbsolute(b.runtimeDir))) return bad2("runtimeDir must be an absolute path (a folder whose node_modules holds onnxruntime-node)");
    if (b.modelFile !== void 0 && (typeof b.modelFile !== "string" || !b.modelFile.trim() || b.modelFile !== path11.basename(b.modelFile) || b.modelFile.includes("\\"))) return bad2("modelFile must be a file name inside modelDir, without a folder");
    if (b.threads !== void 0 && !isInt3(b.threads, 1, 64)) return bad2("threads must be a whole number between 1 and 64");
    if (b.maxTokens !== void 0 && !isInt3(b.maxTokens, 8, 512)) return bad2("maxTokens must be a whole number between 8 and 512");
    if (b.pooling !== void 0 && b.pooling !== "cls" && b.pooling !== "mean") return bad2('pooling must be "cls" or "mean"');
    if (b.precision !== void 0 && (typeof b.precision !== "string" || b.precision.length > 40)) return bad2("precision must be a label of at most 40 characters");
    ls = { modelDir: path11.resolve(b.modelDir), modelFile: b.modelFile ?? DEFAULT_MODEL_FILE, ...b.runtimeDir ? { runtimeDir: path11.resolve(b.runtimeDir) } : {}, threads: b.threads ?? DEFAULT_LOCAL_THREADS, maxTokens: b.maxTokens ?? DEFAULT_LOCAL_MAX_TOKENS, pooling: b.pooling ?? "cls", ...b.precision ? { precision: b.precision } : {} };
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
var redact = (msg, key2) => {
  let m = msg;
  if (key2 && key2.length >= 4) m = m.split(key2).join("***");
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
function requestOf(s, texts, o, key2) {
  const headers = { "content-type": "application/json" };
  if (s.provider !== "gemini") {
    if (key2) headers["authorization"] = `Bearer ${key2}`;
    return { url: s.baseUrl + "/embeddings", headers, body: JSON.stringify({ model: s.model, input: texts, ...s.dimensions ? { dimensions: s.dimensions } : {} }) };
  }
  if (key2) headers["x-goog-api-key"] = key2;
  const taskType = o.task === "query" ? GEMINI_QUERY_TASK : GEMINI_DOCUMENT_TASK;
  const size = s.dimensions ? { outputDimensionality: s.dimensions } : {};
  const method = `${s.baseUrl}/models/${encodeURIComponent(s.model)}`;
  const content = (t) => ({ parts: [{ text: t.slice(0, GEMINI_MAX_TEXT_CHARS) }] });
  if (o.task === "query" && texts.length === 1) return { url: `${method}:embedContent`, headers, body: JSON.stringify({ content: content(texts[0]), taskType, ...size }), single: true };
  return { url: `${method}:batchEmbedContents`, headers, body: JSON.stringify({ requests: texts.map((t, i) => ({ model: `models/${s.model}`, content: content(t), taskType, ...o.task !== "query" && o.titles?.[i] ? { title: o.titles[i].slice(0, GEMINI_MAX_TITLE_CHARS) } : {}, ...size })) }) };
}
function fromGemini(json, single) {
  const j2 = json;
  const rows = single ? [j2?.embedding] : j2?.embeddings;
  return { data: Array.isArray(rows) ? rows.map((r) => ({ embedding: r?.values })) : void 0 };
}
var embeddingDestination = (s) => s.provider === "local" ? { inProcess: true } : { url: s.baseUrl };
var joinedInput = (p) => p.prefix + (p.heading ? p.heading + "\n" : "") + p.text;
function safeToEmbed(s, text2, g, context, source) {
  if (typeof text2 !== "string") {
    const r2 = maskPassage(g, { model: embeddingDestination(s) }, text2, context, source);
    return r2.blocked || r2.refused !== void 0 ? { text: "", ...r2.blocked ? { blocked: true } : {}, ...r2.refused !== void 0 ? { refused: r2.refused } : {} } : { text: joinedInput({ prefix: text2.prefix, heading: r2.heading, text: r2.text }) };
  }
  const prefix = [s.documentPrefix, s.queryPrefix].filter((p) => p && text2.startsWith(p)).sort((a, b) => b.length - a.length)[0] ?? "";
  const r = forModel(g, embeddingDestination(s), text2.slice(prefix.length), context, source);
  return r.blocked || r.refused ? r : { text: prefix + r.text };
}
function safeTexts(s, unsafe, o) {
  const g = o.guarding ?? guarding(o.env);
  const texts = unsafe.map((t, i) => {
    const r = safeToEmbed(s, t, g, o.contexts?.[i] ?? {}, o.sources?.[i] ?? `embed:${i}`);
    if (r.refused) throw new EmbedError("error", r.refused);
    if (r.blocked) throw new EmbedError("error", "a text may not be sent to this embedding endpoint (the redaction policy or a library marked sensitive)");
    return r.text;
  });
  const titles = o.titles?.map((t, i) => {
    if (t === void 0) return t;
    const r = forModel(g, embeddingDestination(s), t, beside(o.contexts?.[i] ?? {}), o.sources?.[i] ?? `embed:${i}`);
    return r.blocked || r.refused ? void 0 : r.text;
  });
  return { texts, o: titles ? { ...o, titles } : o };
}
async function embedTexts(s, unsafe, call) {
  const { texts, o } = safeTexts(s, unsafe, call);
  if (s.provider === "local") return embedLocal(s, texts, o);
  const fetchFn = o.fetchFn ?? fetch;
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const retries = o.retries ?? 2;
  const backoff = o.backoffMs ?? 400;
  const key2 = s.apiKeyEnv ? o.env[s.apiKeyEnv] : void 0;
  const deadline = Date.now() + o.timeoutMs;
  const { url, headers, body, single } = requestOf(s, texts, o, key2);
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
      throw new EmbedError("error", redact(`cannot reach the endpoint${code ? ` (${code})` : ""}`, key2));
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
  const [v] = await embedTexts(s, [s.queryPrefix + query], { env: o.env, timeoutMs: s.queryTimeoutMs, retries: 1, backoffMs: 150, priority: "query", task: "query", sources: ["query"], ...o.guarding ? { guarding: o.guarding } : {}, ...o.context ? { contexts: [o.context] } : {}, ...o.fetchFn ? { fetchFn: o.fetchFn } : {}, ...o.sleep ? { sleep: o.sleep } : {}, ...o.local ? { local: o.local } : {} });
  return v;
}

// src/sgrep.ts
import { execFileSync } from "node:child_process";
import fs9 from "node:fs";
import os4 from "node:os";
import path12 from "node:path";
var isExecutableFile = (c) => {
  try {
    if (c && fs9.statSync(c).isFile()) {
      fs9.accessSync(c, fs9.constants.X_OK);
      return true;
    }
  } catch {
  }
  return false;
};
function sgrepResolve(env = process.env, hint) {
  const home = env.CORTEX_HOME || env.HOME || os4.homedir();
  const list3 = [[hint?.path, hint?.from ?? "config"], [env.SGREP, "SGREP"], [path12.join(home, ".cortex", "bin", "sgrep"), "~/.cortex/bin"], [path12.join(home, ".local", "bin", "sgrep"), "~/.local/bin"], ["/usr/local/bin/sgrep", "/usr/local/bin"]];
  const configured = hint ? { path: hint.path, from: hint.from, usable: isExecutableFile(hint.path) } : void 0;
  for (const [c, source] of list3) if (isExecutableFile(c)) return { binary: c, source, ...configured ? { configured } : {} };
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
    file: path12.isAbsolute(r.path) ? r.path : path12.join(root, r.path),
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
    fs9.mkdirSync(cacheDir, { recursive: true });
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
import crypto4 from "node:crypto";
import fs10 from "node:fs";
import path13 from "node:path";
var VECTORS_BIN = "vectors.bin";
var VECTORS_META = "vectors.meta.json";
var MAGIC = "LBV1";
var HEADER = 16;
var LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
var taskOf = (s) => s.provider === "gemini" ? { document: GEMINI_DOCUMENT_TASK, query: GEMINI_QUERY_TASK } : void 0;
var vectorDir = (storeDir, corpusId) => path13.dirname(indexPath(storeDir, corpusId));
function chunkKey(file, heading, text2) {
  return crypto4.createHash("sha1").update(file).update("\0").update(heading).update("\0").update(text2).digest("hex");
}
function keyFile(corpus, storeDir, file) {
  const bases = [[path13.join(vectorDir(storeDir, corpus.id), "mirror"), "mirror:"], ...(corpus.root ? [corpus.root] : []).concat(corpus.paths).map((r) => [r, ""])];
  for (const [base, tag] of bases) {
    const rel = path13.relative(base, file);
    if (rel && !rel.startsWith("..") && !path13.isAbsolute(rel)) return tag + rel.split(path13.sep).join("/");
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
var embedParts = (c, documentPrefix) => ({ prefix: documentPrefix, heading: c.heading, text: c.text });
var memo2 = /* @__PURE__ */ new Map();
function forgetVectors(storeDir, corpusId) {
  memo2.delete(path13.join(vectorDir(storeDir, corpusId), VECTORS_META));
}
function readVectors(storeDir, corpusId) {
  const dir = vectorDir(storeDir, corpusId);
  const mf = path13.join(dir, VECTORS_META);
  const bf = path13.join(dir, VECTORS_BIN);
  let ms;
  let bs;
  try {
    ms = fs10.statSync(mf);
  } catch {
    memo2.delete(mf);
    return { state: "absent" };
  }
  try {
    bs = fs10.statSync(bf);
  } catch {
    return { state: "corrupt", reason: "vectors.meta.json exists but vectors.bin is missing" };
  }
  const sig = `${ms.mtimeMs}|${ms.ctimeMs}|${ms.size}|${bs.mtimeMs}|${bs.ctimeMs}|${bs.size}|${headerHex(bf)}`;
  const hit = memo2.get(mf);
  if (hit && hit.sig === sig) return hit.read;
  const read2 = load(mf, bf);
  memo2.set(mf, { sig, read: read2 });
  return read2;
}
function headerHex(file) {
  try {
    const fd = fs10.openSync(file, "r");
    try {
      const b = Buffer.alloc(HEADER);
      const n3 = fs10.readSync(fd, b, 0, HEADER, 0);
      return b.toString("hex", 0, n3);
    } finally {
      fs10.closeSync(fd);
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
    meta = JSON.parse(fs10.readFileSync(mf, "utf8"));
  } catch {
    return bad2("vectors.meta.json is not readable JSON");
  }
  if (!meta || meta.version !== 1 || typeof meta.model !== "string" || !Number.isInteger(meta.dim) || meta.dim < 1 || meta.quantize !== "int8" && meta.quantize !== "float32" || !Array.isArray(meta.keys) || meta.keys.length !== meta.count || typeof meta.buildId !== "string" || !meta.prefixes) return bad2("vectors.meta.json is not a version 1 vector file");
  let buf;
  try {
    buf = fs10.readFileSync(bf);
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
  const dot = (q, row2) => {
    const off2 = row2 * dim;
    let s = 0;
    if (i8) {
      for (let i = 0; i < dim; i++) s += q[i] * i8[off2 + i];
      return s / 127;
    }
    for (let i = 0; i < dim; i++) s += q[i] * f32[off2 + i];
    return s;
  };
  return { state: "ok", set: { meta, dim, count: meta.count, quantize: meta.quantize, rowOf, dot, raw: (row2) => u8.subarray(row2 * dim * bytes, (row2 + 1) * dim * bytes) } };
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
  fs10.mkdirSync(dir, { recursive: true, mode: 448 });
  const bytes = info.quantize === "int8" ? 1 : 4;
  const rowBytes = info.dim * bytes;
  const buildId = crypto4.randomBytes(8).toString("hex");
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
  const file = path13.join(dir, name2);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs10.writeFileSync(tmp, data, { mode: 384 });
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
    let j2 = best.length;
    while (j2 > 0 && best[j2 - 1].score < score) j2--;
    best.splice(j2, 0, { index: i, score });
    if (best.length > k) best.pop();
  }
  return best;
}

// src/neural.ts
import path15 from "node:path";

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
import fs11 from "node:fs";
import path14 from "node:path";
function frontMatterTitle(file) {
  if (!isMarkdownExt(path14.extname(file).toLowerCase())) return void 0;
  let lines;
  try {
    lines = fs11.readFileSync(file, "utf8").split(/\r?\n/);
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
  if (!isMarkdownExt(path14.extname(file).toLowerCase())) return void 0;
  let lines;
  try {
    lines = fs11.readFileSync(file, "utf8").split(/\r?\n/);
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
  const stem = path14.basename(file, path14.extname(file));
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
function passageContexts(corpus, store, chunks, keys) {
  const meta = metaView(store, corpus.id)?.docs;
  const out = /* @__PURE__ */ new Map();
  chunks.forEach((c, i) => {
    const above = aboveOf2(chunks, c);
    const within3 = withinOf(chunks, c);
    const have = out.get(keys[i]);
    if (have) {
      const more = within3 ? { within: [...have.within ?? [], ...within3] } : {};
      if (above !== void 0 && have.above === void 0 || within3) out.set(keys[i], { ...have, ...above !== void 0 && have.above === void 0 ? { above } : {}, ...more });
      return;
    }
    const file = c.loc?.src ?? c.file;
    const m = meta?.get(file);
    out.set(keys[i], passageContext({ library: corpus.id, path: corpus.paths.map((r) => path15.relative(r, file)).find((x) => !x.startsWith("..")) ?? file, heading: c.heading, ...c.loc?.headingPath ? { headingPath: c.loc.headingPath } : {}, ...m?.department ? { department: m.department } : {}, ...m?.class ? { documentClass: m.class } : {}, ...corpus.sensitive === true ? { sensitive: true } : {}, ...above !== void 0 ? { above } : {}, ...within3 ? { within: within3 } : {} }));
  });
  return out;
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
  const g = ctx.guarding ?? guarding(env);
  const context = { library: corpus.id, ...corpus.sensitive === true ? { librarySensitive: true } : {} };
  const asked = safeToEmbed(s, query, g, context, "query");
  if (asked.refused || asked.blocked) return { hits: [], outcome: done("error", 0, { ...mark, message: asked.refused ?? "the question may not be sent to this endpoint (redaction policy)" }) };
  const id = `${s.provider ?? ""}|${s.baseUrl}|${s.model}|${s.dimensions ?? ""}|${s.queryPrefix}|${local ? `${s.local.modelDir}|${s.local.modelFile}|${s.local.pooling}|${s.local.maxTokens}|` : ""}${asked.text}`;
  const p = ctx.queries.get(id) ?? (() => {
    const q = embedQuery(s, query, { env, guarding: g, context, ...ctx.fetchFn ? { fetchFn: ctx.fetchFn } : {}, ...ctx.sleep ? { sleep: ctx.sleep } : {}, ...ctx.local ? { local: ctx.local } : {} });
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
      entries.set(keys[i], embedParts(c, s.documentPrefix));
      if (titleOf) titles.set(keys[i], titleOf(c));
    }
  });
  const prior = readVectors(store, id);
  const keep = /* @__PURE__ */ new Map();
  let priorMeta = null;
  if (prior.state === "ok" && !o.force && vectorReusable(prior.set.meta, s, found)) {
    priorMeta = prior.set.meta;
    for (const k of entries.keys()) {
      const row2 = prior.set.rowOf.get(k);
      if (row2 !== void 0) keep.set(k, prior.set.raw(row2).slice());
    }
  }
  const g = guarding(env);
  const contexts = passageContexts(corpus, store, idx.chunks, keys);
  let withheld = 0;
  let refusal;
  const todo = [...entries].filter(([k]) => !keep.has(k)).filter(([k, t]) => {
    const r2 = safeToEmbed(s, t, g, contexts.get(k), `embed:${k}`);
    if (r2.refused) refusal = r2.refused;
    if (r2.blocked) withheld++;
    return !r2.refused && !r2.blocked;
  });
  const guarded = (lines) => {
    const n3 = noticeOf(g);
    return { lines: [...lines, ...withheld ? [`${id}: ${num(withheld)} passages are not sent to this embedder (redaction policy); they are found by words only.`] : [], ...n3 ? [`${id}: ${n3.sentence}`] : []], ...n3 ? { redaction: n3 } : {} };
  };
  if (refusal !== void 0) return out({ state: "refused", exitCode: 3, total: entries.size, reused: keep.size, lines: [`${id}: not embedded: ${refusal}. Nothing was sent.`] });
  const chars = todo.reduce((n3, [, t]) => n3 + joinedInput(t).length, 0);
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
    return out({ state: "up-to-date", total: entries.size, reused: keep.size, ...guarded([entries.size ? `${id}: neural embeddings up to date (${num(entries.size - withheld)} passages${dim2 ? `, ${s.model}, ${dim2}-d, ${s.quantize}` : ""})` : `${id}: no passages to embed`]) });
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
        return await embedTexts(s, batch.map(([, t]) => t), { env, guarding: g, contexts: batch.map(([k]) => contexts.get(k)), sources: batch.map(([k]) => `embed:${k}`), timeoutMs: s.indexTimeoutMs, retries: 3, backoffMs: 400, priority: "index", ...titleOf ? { task: "document", titles: batch.map(([k]) => titles.get(k)) } : {}, ...limitMs > 0 ? { deferRateLimit: true } : {}, ...o.fetchFn ? { fetchFn: o.fetchFn } : {}, ...o.sleep ? { sleep: o.sleep } : {}, ...o.local ? { local: o.local } : {} });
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
      batch.forEach(([k], j2) => keep.set(k, encodeRow(vecs[j2], s.quantize)));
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
  return out({ state: "embedded", total: entries.size, reused: keep.size - done, embedded: done, estimate, ...guarded([`${id}: embedded ${num(done)} passages (${num(keep.size - done)} reused) with ${s.model}, ${dim}-d ${s.quantize}, ${Date.now() - t0} ms`]) });
}

// src/exclude.ts
import path16 from "node:path";
var MAX_EXCLUDE = 500;
function excludeProblem(v) {
  if (v === void 0) return void 0;
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || x === "")) return "exclude must be an array of document paths (non-empty strings).";
  return v.length > MAX_EXCLUDE ? `exclude may hold at most ${MAX_EXCLUDE} names.` : void 0;
}
var unknownLine = (unknown) => `Excluded names that match no file: ${unknown.join(", ")}.`;
var origOf = (c) => c.loc?.src ?? c.file;
var relIn = (roots, f) => {
  for (const r of roots) {
    const x = path16.relative(r, f);
    if (!x.startsWith("..")) return x;
  }
  return f;
};
function resolveExclusion(cfg, env, names, searched, reader, g) {
  if (!names?.length) return void 0;
  const store = storeRoot(cfg, env);
  const wanted = new Set(names);
  const found = /* @__PURE__ */ new Set();
  const memo4 = /* @__PURE__ */ new Map();
  const shownOf = (c, files) => {
    if (reader && hiddenLibraries(cfg, reader).has(c.id)) return [];
    const chunks = buildIndex(c, store).chunks;
    const mine = new Map(files.map((f) => [f, []]));
    for (const ch of chunks) mine.get(origOf(ch))?.push(ch);
    if (!reader) return files.filter((f) => mine.get(f).length > 0);
    const docs = resolveMetadata(cfg, c) ? metaView(store, c.id)?.docs : void 0;
    const probe = { get policy() {
      return g.policy;
    }, tally: new Tally() };
    return files.filter((f) => {
      const all = mine.get(f);
      const rel = relIn(c.paths, f);
      const meta = docs?.get(f);
      return all.some((ch) => {
        const above = aboveOf2(chunks, ch);
        const context = hitContext({ corpus: c.id, rel, heading: ch.heading, ...ch.loc ? { loc: ch.loc } : {}, ...meta ? { meta } : {}, ...above === void 0 ? {} : { [ABOVE]: above }, [WHOLE]: { chunks, chunk: ch } }, c);
        return !maskPassage(probe, reader, { heading: ch.heading, text: ch.text }, context, `exclude:${rel}:${ch.start}`).blocked;
      });
    });
  };
  const dropped = (c) => {
    let got = memo4.get(c.id);
    if (got) return got;
    const copies = pdfCopyDir(store, c.id) + path16.sep;
    const hit = /* @__PURE__ */ new Map();
    for (const f of listFiles(c)) {
      if (f.startsWith(copies)) continue;
      const rel = relIn(c.paths, f);
      const as = [rel, `${c.id}:${rel}`].filter((n3) => wanted.has(n3));
      if (as.length) hit.set(f, as);
    }
    got = new Set(hit.size ? shownOf(c, [...hit.keys()]) : []);
    memo4.set(c.id, got);
    return got;
  };
  for (const c of searched) for (const f of dropped(c)) {
    const rel = relIn(c.paths, f);
    found.add(rel);
    found.add(`${c.id}:${rel}`);
  }
  return { dropped, unknown: [...wanted].filter((n3) => !found.has(n3)) };
}
var kept2 = /* @__PURE__ */ new WeakMap();
function without(chunks, drop) {
  if (!drop?.size) return chunks;
  const key2 = [...drop].sort().join("\0");
  const per = kept2.get(chunks) ?? kept2.set(chunks, /* @__PURE__ */ new Map()).get(chunks);
  const got = per.get(key2);
  if (got) return got;
  const rest = chunks.filter((c) => !drop.has(origOf(c)));
  const out = rest.length === chunks.length ? chunks : rest;
  if (per.size >= 8) per.delete(per.keys().next().value);
  per.set(key2, out);
  return out;
}
var goneFiles = (chunks, drop) => new Set(drop?.size ? [...drop, ...chunks.filter((c) => drop.has(origOf(c))).map((c) => c.file)] : []);
function pendingWithout(cfg, env, corpus, counts, drop, isCurrent) {
  if (!drop?.size || !counts.total) return counts;
  const entries = readIndexFile(indexPath(storeRoot(cfg, env), corpus.id))?.files ?? {};
  let { pending, total } = counts;
  for (const f of drop) {
    if (!isExtractExt(path16.extname(f))) continue;
    total--;
    const e = entries[f];
    if (!e || !isCurrent(f, e)) pending--;
  }
  return { pending, total };
}
function graphWithout(g, corpus, store, chunks, drop) {
  if (!drop?.size) return g;
  const rels = new Set([...drop].map((f) => relIn(corpus.paths, f)));
  const keys = chunkKeys(corpus, store, chunks);
  const gone = new Set(chunks.flatMap((c, i) => drop.has(origOf(c)) ? [keys[i]] : []));
  chunks.forEach((c, i) => {
    if (!drop.has(origOf(c))) gone.delete(keys[i]);
  });
  const goneDocs = /* @__PURE__ */ new Set();
  const documents = g.documents.map((d, i) => {
    const all = [d.rel, ...d.copies ?? []];
    const left = all.filter((r) => !rels.has(r));
    if (left.length === all.length) return d;
    const [first, ...others] = left;
    if (first === void 0) {
      goneDocs.add(i);
      return { rel: "", title: "", ext: "" };
    }
    const { copies: _c, ...rest } = d;
    void _c;
    return { ...rest, rel: first, ext: path16.extname(first).slice(1).toLowerCase(), ...others.length ? { copies: others } : {} };
  });
  const entities = {};
  const mentions = {};
  for (const [id, e] of Object.entries(g.entities)) {
    const before = g.mentions[id] ?? [];
    const left = before.filter((k) => !gone.has(k));
    const own = e.doc !== void 0 && !goneDocs.has(e.doc);
    if (!left.length && !own && (before.length || e.doc !== void 0)) continue;
    const { doc: _d, ...rest } = e;
    void _d;
    entities[id] = { ...rest, n: Math.max(left.length, e.n - (before.length - left.length)), ...own ? { doc: e.doc } : {} };
    if (left.length) mentions[id] = left;
  }
  const relations = g.relations.flatMap((r) => {
    if (!entities[r.src] || !entities[r.dst]) return [];
    const to = new Set(g.mentions[r.dst] ?? []);
    const lost = r.kind === "part_of" ? 0 : (g.mentions[r.src] ?? []).filter((k) => to.has(k) && gone.has(k)).length;
    const now = lost ? { ...r, weight: Math.max(1, r.weight - lost) } : r;
    if (!r.chunkKey || !gone.has(r.chunkKey)) return [now];
    const other = new Set(mentions[r.dst] ?? []);
    if (!(mentions[r.src] ?? []).some((k) => other.has(k))) return [];
    const { chunkKey: _k, evidence: _e, ...rest } = now;
    void _k;
    void _e;
    return [rest];
  });
  return { ...g, documents, entities, mentions, chunks: Object.fromEntries(Object.entries(g.chunks).filter(([k]) => !gone.has(k))), relations };
}

// src/retrieve.ts
import fs12 from "node:fs";
import path17 from "node:path";
var headCache = /* @__PURE__ */ new Map();
function headerMatches(file, pattern) {
  const k = file + "|" + pattern;
  const got = headCache.get(k);
  if (got !== void 0) return got;
  let hit = false;
  try {
    const fd = fs12.openSync(file, "r");
    try {
      const buf = Buffer.alloc(1500);
      const n3 = fs12.readSync(fd, buf, 0, 1500, 0);
      hit = new RegExp(pattern).test(buf.toString("utf8", 0, n3));
    } finally {
      fs12.closeSync(fd);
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
var carried = (chunks, c) => {
  const above = aboveOf2(chunks, c);
  return { ...above === void 0 ? {} : { [ABOVE]: above }, [WHOLE]: { chunks, chunk: c } };
};
function inFrontMatter(h, first) {
  if (!first || first.loc || h.end >= first.start || !isMarkdownExt(path17.extname(h.file).toLowerCase())) return false;
  try {
    return h.end <= frontMatterLines(fs12.readFileSync(h.file, "utf8").split(/\r?\n/));
  } catch {
    return false;
  }
}
function semanticFetch(query, root, ask, left, gone, cacheDir, env, hint) {
  if (!gone.size) return sgrepSearch(query, root, ask, cacheDir, env, hint);
  let n3 = ask + Math.min(left, 500);
  let all = sgrepSearch(query, root, n3, cacheDir, env, hint);
  let rest = all.filter((h) => !gone.has(h.file));
  while (rest.length < ask && all.length >= n3) {
    n3 *= 2;
    const more = sgrepSearch(query, root, n3, cacheDir, env, hint);
    if (!more.length) break;
    all = more;
    rest = all.filter((h) => !gone.has(h.file));
  }
  return rest.slice(0, ask);
}
var origOf2 = (c) => c.loc?.src ?? c.file;
var allowOf = (mo) => {
  const t = mo?.test;
  return t ? (c) => t(mo.docs.get(origOf2(c))) : void 0;
};
var metaOf = (mo, c) => {
  const m = mo?.docs.get(origOf2(c));
  return m ? { meta: structuredClone(m) } : {};
};
var RRF_K = 60;
var SECOND_PASS_SCORE = 0.01;
function search(corpus, query, k, storeDir, env = process.env, mo, drop) {
  const idx = buildIndex(corpus, storeDir);
  const chunks = without(idx.chunks, drop);
  if (!chunks.length) return [];
  const allow = allowOf(mo);
  const gone = goneFiles(idx.chunks, drop);
  const LEX = Number(env["LIBRARIAN_LEX_DEPTH"] ?? poolSettings(corpus).wordDepth ?? DEFAULT_WORD_DEPTH), SEM = Number(env["LIBRARIAN_SEM_DEPTH"] ?? 8);
  const lex = bm25For(chunks, corpus).search(stripAnswerInstruction(query), LEX, allow);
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
    for (const c of chunks) (byFile.get(c.file) ?? byFile.set(c.file, []).get(c.file)).push(c);
    const floor = corpus.semanticMin ?? 0.3;
    const ASK = Math.max(SEM * 5, 40);
    const mirror = path17.join(path17.dirname(indexPath(storeDir, corpus.id)), "mirror");
    const semRoots = fs12.existsSync(mirror) ? [...corpus.paths, mirror] : corpus.paths;
    const semHits = semRoots.flatMap((root) => semanticFetch(query, root, ASK, idx.chunks.length - chunks.length, gone, path17.join(storeDir, ".sgrep-cache"), env, sgrepHintOf(corpus)));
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
    const base = path17.basename(c.loc?.src ?? file);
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
    ...carried(chunks, e.chunk),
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
    const x = path17.relative(r, f);
    if (!x.startsWith("..")) return x;
  }
  return f;
};
var locFields = (corpus, storeDir, roots, loc) => ({ loc, cite: formatCite(relTo(roots, loc.src), loc), open: openAt(loc, loc.pageSource === "pdf-copy" ? pdfCopyPathFor(corpus, storeDir, loc.src) : void 0) });
async function searchAsync(corpus, cfg, query, k, storeDir, env = process.env, ctx = { queries: /* @__PURE__ */ new Map() }, mo, drop) {
  const r = resolveEmbedding(cfg, corpus, env);
  const engine = engineOf(cfg, corpus);
  corpus = withPool(cfg, corpus);
  if (r.kind === "none") return { hits: search(corpus, query, k, storeDir, env, mo, drop) };
  if (r.kind === "off") return { hits: search(corpus, query, k, storeDir, env, mo, drop), ...r.killed ? { note: `Neural embeddings are switched off (LIBRARIAN_EMBEDDING=off) for ${corpus.id}; ${fallbackLabel(engine === "embedding" ? "auto" : engine, env, sgrepHintOf(corpus))}.` } : {} };
  if (r.kind === "invalid") return { hits: search(engine === "embedding" ? { ...corpus, semantic: false } : corpus, query, k, storeDir, env, mo, drop), note: `Neural embeddings were not used for ${corpus.id}: ${r.reason}; ${fallbackLabel(engine, env, sgrepHintOf(corpus))}.` };
  const s = r.s;
  const idx = buildIndex(corpus, storeDir);
  const chunks = without(idx.chunks, drop);
  if (!chunks.length) return { hits: [] };
  const allow = allowOf(mo);
  const gone = goneFiles(idx.chunks, drop);
  const LEX = Number(env["LIBRARIAN_LEX_DEPTH"] ?? poolSettings(corpus).wordDepth ?? DEFAULT_WORD_DEPTH), SEM = Number(env["LIBRARIAN_SEM_DEPTH"] ?? 8);
  const lex = bm25For(chunks, corpus).search(stripAnswerInstruction(query), LEX, allow);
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
  const neural = engine === "sgrep" ? null : await neuralHits(corpus, s, query, chunks, storeDir, env, ctx, env["LIBRARIAN_SEM_DEPTH"] !== void 0 ? SEM : s.depth, allow);
  if (neural?.outcome.state === "ok") neural.hits.filter((h) => !h.fill).forEach((h, i) => add(h.chunk, i + 1, "semantic", { nsem: h.score }));
  const second = !lex.length && neural?.outcome.state === "ok" && neural.hits.length ? bm25For(chunks, corpus).search(stripAnswerInstruction(query), LEX, allow, s.wordsFloor) : [];
  const useSgrep = s.engine === "both" || s.engine === "auto" && neural?.outcome.state !== "ok";
  if (useSgrep) {
    const byFile = /* @__PURE__ */ new Map();
    for (const c of chunks) (byFile.get(c.file) ?? byFile.set(c.file, []).get(c.file)).push(c);
    const floor = corpus.semanticMin ?? 0.3;
    const ASK = Math.max(SEM * 5, 40);
    const mirror = path17.join(path17.dirname(indexPath(storeDir, corpus.id)), "mirror");
    const semRoots = fs12.existsSync(mirror) ? [...corpus.paths, mirror] : corpus.paths;
    const semHits = semRoots.flatMap((root) => semanticFetch(query, root, ASK, idx.chunks.length - chunks.length, gone, path17.join(storeDir, ".sgrep-cache"), env, sgrepHintOf(corpus)));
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
    const base = path17.basename(c.loc?.src ?? file);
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
    ...carried(chunks, e.chunk),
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
import path18 from "node:path";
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
var ENV_NAME5 = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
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
  const each3 = searched.map((c) => c.rerank?.documentSlots === void 0 ? block : slotsOf(c.rerank.documentSlots, topN));
  return { slots: each3.length ? Math.max(...each3) : block, ...Object.keys(own).length ? { own } : {} };
}
function resolveLocal(b, searched) {
  const bad2 = (reason) => ({ kind: "invalid", reason });
  if (typeof b.model !== "string" || !b.model.trim()) return bad2('model is required for the "local" provider (a name for the model, shown in the reports, for example "ms-marco-MiniLM-L-12-v2")');
  if (b.model.length > 200) return bad2("model must be a text of at most 200 characters");
  if (typeof b.modelDir !== "string" || !b.modelDir.trim()) return bad2('modelDir is required for the "local" provider (the absolute folder that holds the model file and tokenizer.json)');
  if (!path18.isAbsolute(b.modelDir)) return bad2("modelDir must be an absolute path");
  if (b.runtimeDir !== void 0 && (typeof b.runtimeDir !== "string" || !path18.isAbsolute(b.runtimeDir))) return bad2("runtimeDir must be an absolute path (a folder whose node_modules holds onnxruntime-node)");
  if (b.modelFile !== void 0 && (typeof b.modelFile !== "string" || !b.modelFile.trim() || b.modelFile !== path18.basename(b.modelFile) || b.modelFile.includes("\\"))) return bad2("modelFile must be a file name inside modelDir, without a folder");
  if (b.threads !== void 0 && !isInt4(b.threads, 1, 64)) return bad2("threads must be a whole number between 1 and 64");
  if (b.maxTokens !== void 0 && !isInt4(b.maxTokens, 16, 512)) return bad2("maxTokens must be a whole number between 16 and 512");
  const common = commonProblem(b);
  if (common) return bad2(common);
  const ds = documentSlotsOf(b, searched, b.topN ?? DEFAULT_LOCAL_RERANK_TOP_N);
  if ("problem" in ds) return bad2(ds.problem);
  const local = { modelDir: path18.resolve(b.modelDir), modelFile: b.modelFile ?? DEFAULT_LOCAL_RERANK_MODEL_FILE, ...b.runtimeDir ? { runtimeDir: path18.resolve(b.runtimeDir) } : {}, threads: b.threads ?? DEFAULT_LOCAL_RERANK_THREADS, maxTokens: b.maxTokens ?? DEFAULT_LOCAL_RERANK_MAX_TOKENS };
  return { kind: "on", s: { provider: "local", local, baseUrl: "", host: LOCAL_RERANK_HOST, private: true, model: b.model.trim(), topN: b.topN ?? DEFAULT_LOCAL_RERANK_TOP_N, blend: b.blend ?? DEFAULT_RERANK_BLEND, maxChars: b.maxChars ?? DEFAULT_RERANK_MAX_CHARS, timeoutMs: b.timeoutMs ?? DEFAULT_LOCAL_RERANK_TIMEOUT_MS, documentSlots: ds.slots, ...orderSettings(b) } };
}
var MODEL_PATH = /^@?[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
var ACCOUNT_ID = /^[A-Za-z0-9_-]{1,64}$/;
function workersAiBlock(b, env) {
  if (typeof b.model !== "string" || !b.model.trim()) return { problem: 'model is required for the "workers-ai" provider (for example "@cf/baai/bge-reranker-base")' };
  const model = b.model.trim();
  if (!MODEL_PATH.test(model) || model.split("/").some((x) => x === "." || x === "..")) return { problem: 'model must be a model name such as "@cf/baai/bge-reranker-base"' };
  if (b.accountIdEnv !== void 0 && (typeof b.accountIdEnv !== "string" || !ENV_NAME5.test(b.accountIdEnv))) return { problem: "accountIdEnv must be the NAME of an environment variable" };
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
  if (b.apiKeyEnv !== void 0 && (typeof b.apiKeyEnv !== "string" || !ENV_NAME5.test(b.apiKeyEnv))) return bad2("apiKeyEnv must be the NAME of an environment variable (the key itself must never be written in a configuration file)");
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
var redact2 = (msg, key2) => {
  let m = msg;
  if (key2 && key2.length >= 4) m = m.split(key2).join("***");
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
  const j2 = json;
  if (j2?.success === false) throw new RerankError("error", "the endpoint answered that the request failed");
  const rows = j2?.result?.response ?? j2?.response;
  if (!Array.isArray(rows)) throw new RerankError("error", "the reply holds no list of scores");
  return parseScores(rows.map((r) => ({ index: r?.id, score: r?.score })), want);
}
async function rerankScores(s, query, unsafe, o) {
  const g = o.guarding ?? guarding(o.env);
  const to = s.provider === "local" ? { inProcess: true } : { url: s.baseUrl };
  const asked = forModel(g, to, query, {}, "query");
  if (asked.refused || asked.blocked) throw new RerankError("error", asked.refused ?? "the question may not be sent to this reranker (redaction policy)");
  const sent = [];
  const docs = [];
  unsafe.forEach((text2, i) => {
    const r = maskPassage(g, { model: to }, typeof text2 === "string" ? { text: text2 } : text2, o.contexts?.[i] ?? {}, o.sources?.[i] ?? `rerank:${i}`);
    if (r.refused) throw new RerankError("error", r.refused);
    if (r.blocked) {
      o.withheld?.add(i);
      return;
    }
    const doc2 = r.heading ? `${r.heading}
${r.text}` : r.text;
    sent.push(i);
    docs.push(o.maxChars === void 0 ? doc2 : doc2.slice(0, o.maxChars));
  });
  if (!docs.length && unsafe.length) throw new RerankError("error", "no passage may be sent to this reranker (the redaction policy or a library marked sensitive)");
  const scores = await sendScores(s, asked.text, docs, o);
  if (docs.length === unsafe.length) return scores;
  const out = new Array(unsafe.length).fill(Math.min(...scores));
  sent.forEach((from, at) => {
    out[from] = scores[at];
  });
  return out;
}
async function sendScores(s, query, docs, o) {
  if (s.provider === "local") return localScores(s, query, docs, o);
  const fetchFn = o.fetchFn ?? fetch;
  const key2 = s.apiKeyEnv ? o.env[s.apiKeyEnv] : void 0;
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
      res = await fetchFn(url, { method: "POST", redirect: "error", signal: ctl.signal, headers: { "content-type": "application/json", ...key2 ? { authorization: `Bearer ${key2}` } : {} }, body });
    } catch (e) {
      if (isAbort2(e)) throw new RerankError("timeout", timeoutMsg);
      const cause = e?.cause;
      const code = cause?.code ?? cause?.errors?.[0]?.code;
      throw new RerankError("error", redact2(`cannot reach the endpoint${code ? ` (${code})` : ""}`, key2));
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
var cut = (pool, k) => pool.slice(0, k).map((h, i) => ({ ...h, n: i + 1 }));
var fusedKept = (reason, state, hits, k, note, fix) => ({ hits: cut(hits, k), info: { state, order: "fused", reason, ...fix ? { fix } : {} }, ...note ? { note } : {} });
function reduceReranked(reduce, ordered, window, k, keep) {
  const kept3 = reduce(ordered);
  const take = /* @__PURE__ */ new Set();
  const claim = (is) => {
    const i = kept3.findIndex((h, at) => !take.has(at) && is(h));
    if (i >= 0) take.add(i);
  };
  for (const p of reduce(window).slice(0, Math.max(0, Math.min(keep, Math.floor(k / 2))))) claim((h) => h.corpus === p.corpus && (h.rel === p.rel || h.alsoIn?.includes(p.rel) === true));
  for (let i = 0; i < kept3.length && take.size < k; i++) take.add(i);
  return kept3.filter((_, i) => take.has(i));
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
    const list3 = all.slice(0, listed);
    const kept3 = reduce(list3);
    const file = (h, rel = h.rel) => `${h.corpus}\0${rel}`;
    const passage = (h) => `${file(h)}\0${h.start}\0${h.end}`;
    const sameAs = /* @__PURE__ */ new Map();
    for (const h of kept3) for (const rel of h.alsoIn ?? []) sameAs.set(file(h, rel), file(h));
    const documentOf = (h) => sameAs.get(file(h)) ?? file(h);
    const at = /* @__PURE__ */ new Map();
    list3.forEach((h, i) => {
      if (!at.has(passage(h))) at.set(passage(h), i);
    });
    const best = /* @__PURE__ */ new Map();
    for (const h of kept3) {
      if (best.size >= slots) break;
      const i = at.get(passage(h));
      if (i !== void 0 && !best.has(documentOf(h))) best.set(documentOf(h), i);
    }
    for (const [document, i] of best) {
      const places4 = /* @__PURE__ */ new Map();
      for (const j2 of [...picked].sort((a, b) => a - b)) if (j2 < listed) {
        const d = documentOf(all[j2]);
        places4.set(d, [...places4.get(d) ?? [], j2]);
      }
      if (!places4.has(document)) {
        const most = [...places4.values()].sort((a, b) => b.length - a.length || b[b.length - 1] - a[a.length - 1])[0];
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
  const list3 = o.perDocument?.candidates ?? pool;
  const extra = list3.length ? o.extra ?? [] : [];
  const all = [...list3, ...extra];
  const window = o.perDocument ? documentWindow(all, list3.length, Math.min(extra.length, Math.max(0, s.topN - pool.length)), o.perDocument.reduce, s.topN, s.documentSlots ?? defaultSlots(s.topN)) : { picked: all.slice(0, s.topN).map((_, i) => i), covered: 0 };
  const head = window.picked.map((i) => all[i]);
  const admitted = window.picked.filter((i) => i < list3.length).length;
  if (head.length < 2 || admitted < 1) return fusedKept("fewer than two passages", "skipped", pool, k);
  try {
    const withheld = /* @__PURE__ */ new Set();
    const scores = await rerankScores(s, query, head.map((h) => ({ heading: h.heading, text: h.text })), { ...o, maxChars: s.maxChars, contexts: head.map((h) => hitContext(h)), sources: head.map(sourceKey), withheld });
    const own = scores.slice(0, admitted).sort((a, b) => a - b);
    const mid = Math.floor(own.length / 2);
    const bar = own.length < RERANK_MIN_LISTED_TO_ADMIT ? Number.POSITIVE_INFINITY : own.length % 2 ? own[mid] : (own[mid - 1] + own[mid]) / 2;
    const passing = Array.from({ length: head.length - admitted }, (_, j2) => admitted + j2).filter((i) => scores[i] > bar).sort((a, b) => scores[b] - scores[a] || a - b).slice(0, RERANK_MAX_ADMITTED);
    const dropped = /* @__PURE__ */ new Set();
    for (let i = admitted; i < head.length; i++) if (!passing.includes(i)) dropped.add(i);
    const keep = head.map((_, i) => i).filter((i) => !dropped.has(i));
    const remap = new Map(keep.map((from, to) => [from, to]));
    const sent = new Set(window.picked);
    const items = [...keep.map((i) => head[i]), ...list3.filter((_, i) => !sent.has(i))];
    const bySim = s.blendBy === "similarity" && head.some((h) => h[SIMILARITY] !== void 0);
    const blended = bySim ? blendValues(head.map((h) => h[SIMILARITY] ?? 0), scores, s.blend) : blendOrder(scores, s.blend);
    const order = blended.filter((i) => !dropped.has(i)).map((i) => remap.get(i));
    const scored = (i) => ({ ...items[i], ...i < keep.length && !withheld.has(keep[i]) ? { rerankScore: Math.round(scores[keep[i]] * 1e5) / 1e5 } : {}, ...i < keep.length && keep[i] >= admitted ? { admittedBy: "rerank" } : {} });
    const picked = o.perDocument ? reduceReranked(o.perDocument.reduce, [...order, ...items.map((_, i) => i).slice(order.length)].map(scored), keep.map((_, i) => scored(i)), k, s.keepFused ?? RERANK_FUSED_KEEP) : arrangeWindow(order, items.length, k, s.keepFused).map(scored);
    const hits = picked.map((h, pos) => ({ ...h, n: pos + 1 }));
    return { hits, info: { state: "ok", order: "blend", blend: s.blend, candidates: head.length, ...bySim ? { blendBy: "similarity" } : {}, ...o.perDocument ? { perDocumentAfter: true } : {}, ...window.covered > 0 ? { documentSlots: window.covered } : {} }, ...s.blendBy === "similarity" && !bySim ? { note: "rerank: no meaning similarity for these passages (no neural embedding leg answered), so the ranks were blended, not the similarity and the score." } : {} };
  } catch (e) {
    const reason = e instanceof RerankError ? e.message : "the reranker failed";
    const fix = e instanceof RerankError ? e.fix : void 0;
    return fusedKept(reason, "failed", pool, k, `rerank: failed (${reason}); the fused order is kept.${fix ? ` fix: ${fix}` : ""}`, fix);
  }
}
function rerankReport(cfg, libraries2, env = process.env, local) {
  const r = resolveRerank(cfg, libraries2, env);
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
  const ds = documentSlotsOf(b, libraries2, s.topN);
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
async function probeRerank(cfg, libraries2, env, report, probeQuery, o = {}) {
  if (report.state !== "configured") return report;
  const r = resolveRerank(cfg, libraries2, env);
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
  const say = (list3) => list3.map(([id, n3]) => `library ${id}: ${n3}`).join(", ");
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
import fs13 from "node:fs";
import path19 from "node:path";
var graphDir = (storeDir, corpusId) => path19.dirname(indexPath(storeDir, corpusId));
var graphPath = (storeDir, corpusId) => path19.join(graphDir(storeDir, corpusId), GRAPH_FILE);
var graphDocsPath = (storeDir, corpusId) => path19.join(graphDir(storeDir, corpusId), GRAPH_DOCS_FILE);
function writeJsonAtomic(file, value) {
  fs13.mkdirSync(path19.dirname(file), { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}.${randomBytes2(3).toString("hex")}.tmp`;
  try {
    fs13.writeFileSync(tmp, JSON.stringify(value), { mode: 384 });
    fs13.chmodSync(tmp, 384);
    fs13.renameSync(tmp, file);
  } catch (e) {
    try {
      fs13.unlinkSync(tmp);
    } catch {
    }
    throw e;
  }
}
var isObj5 = (x) => !!x && typeof x === "object" && !Array.isArray(x);
function readGraphFile(file) {
  let j2;
  try {
    j2 = JSON.parse(fs13.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!isObj5(j2) || j2["version"] !== GRAPH_VERSION || !isObj5(j2["entities"]) || !isObj5(j2["mentions"]) || !isObj5(j2["chunks"]) || !Array.isArray(j2["relations"]) || !Array.isArray(j2["documents"]) || !isObj5(j2["counts"])) return null;
  return j2;
}
function readDocsCache(file) {
  let j2;
  try {
    j2 = JSON.parse(fs13.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!isObj5(j2) || j2["version"] !== 1 || j2["rulesVersion"] !== GRAPH_RULES_VERSION || typeof j2["settingsKey"] !== "string" || !isObj5(j2["docs"])) return null;
  return j2;
}
var memo3 = /* @__PURE__ */ new Map();
function loadGraphFile(storeDir, corpusId) {
  const file = graphPath(storeDir, corpusId);
  let st;
  try {
    st = fs13.statSync(file);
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
import path20 from "node:path";

// src/graphShield.ts
import { createHmac, randomBytes as randomBytes3 } from "node:crypto";

// src/graphRules.ts
import crypto5 from "node:crypto";
var CONTROL2 = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
var CLOSE_OF = { "(": ")", "[": "]", "{": "}" };
var OPEN_OF = { ")": "(", "]": "[", "}": "{" };
function closerOf(t, i) {
  const o = t[i];
  const c = CLOSE_OF[o];
  let d = 0;
  for (let j2 = i; j2 < t.length; j2++) {
    if (t[j2] === o) d++;
    else if (t[j2] === c) {
      d--;
      if (d === 0) return j2;
    }
  }
  return -1;
}
function hasOpener(t, j2) {
  const c = t[j2];
  const o = OPEN_OF[c];
  let d = 0;
  for (let k = j2; k >= 0; k--) {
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
  for (let guard2 = 0; guard2 < 60; guard2++) {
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
  for (let guard2 = 0; guard2 < 20; guard2++) {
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
  return t.slice(0, 70).replace(/-+$/g, "") + "-" + crypto5.createHash("sha1").update(t).digest("hex").slice(0, 8);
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
function splitRow(line2) {
  const t = line2.trim();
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
    const line2 = lines[i];
    const here = pos;
    pos += line2.length + 1;
    const cells = splitRow(line2);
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
var HEADING_LINE3 = /^(?:#{1,6}|={1,6})\s+(.*\S)\s*#*\s*$/;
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
function extractChunk(c, key2, m, timeouts) {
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
  const scan3 = blankLinkTargets(text2);
  const claimed = [];
  const free = (a, b) => claimed.every(([x, y]) => b <= x || a >= y);
  m.runners.forEach((p, idx) => {
    const res = p.runner.run(scan3);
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
  for (const m2 of scan3.matchAll(SECTION_REF)) refs.push({ type: "section", number: m2[1], pos: m2.index ?? 0 });
  const firstLine = text2.slice(0, text2.indexOf("\n") < 0 ? text2.length : text2.indexOf("\n")).trim();
  const hm = HEADING_LINE3.exec(firstLine);
  const hn = [];
  for (const h of trail) {
    const x = headingNumber(h, m, timeouts);
    if (x) hn.push(x);
  }
  return { k: key2, t: trail, s: c.start, e: c.end, f: found, r: refs, ...hm ? { hl: cleanName(hm[1]).slice(0, 120) } : {}, ...hn.length ? { hn } : {} };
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
    let j2 = i;
    while (!toks[toks.length - 1][3] && j2 + 2 < parts.length) {
      const nx = LETTER_TOKEN.exec(parts[j2 + 2]);
      if (!nx || nx[1]) break;
      toks.push(nx);
      gaps.push(parts[j2 + 1]);
      j2 += 2;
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
    i = j2 + 1;
  }
  return out.join("");
}
var MONTH3 = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
var DATE_ONLY = new RegExp(`^(?:(?:date|effective(?: date)?|issued|issue date|revised|revision date|printed|last (?:updated|revised))\\s*[:\\-]?\\s*)?(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH3}\\.?,?\\s+\\d{2,4}|${MONTH3}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{2,4}|${MONTH3}\\.?\\s+\\d{4})$`, "i");
var PAGE_OF = /(?<![\p{L}\p{N}])(?:page|pg|p)\.?\s*\d+\s*(?:of|\/|\\)\s*\d+(?![\p{L}\p{N}])/iu;
var PAGE_ONLY = /^(?:page|pg|p)\.?\s*\d+$/i;
var REV_ONLY = /^rev(?:ision)?\.?\s*[:#]?\s*[A-Za-z0-9]{1,3}(?:\.\d{1,2})?(?:\s*[,;|]?\s*(?:(?:page|pg)\b.*|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}))?$/i;
function isRunningLine(name2) {
  const t = name2.trim();
  if (!t) return false;
  return PAGE_OF.test(t) || PAGE_ONLY.test(t) || REV_ONLY.test(t) || DATE_ONLY.test(t);
}
var foldText = (s) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// src/graphShield.ts
var OPAQUE_ID = /^(?:[^:]+:)?entity-[0-9a-f]{12}$/;
var WITHHELD_ENTITY = "This entity is withheld from this reader: its name holds something that is masked here, so neither its id nor what it names is shown.";
var key;
var passageSpans = /* @__PURE__ */ new WeakMap();
var PASSAGES_KEPT = 2e4;
var squash = (s) => s.toLowerCase().replace(/[\s\u00a0_-]+/g, "");
function shieldOf(L, store, viewer, known) {
  const { g: guarding2, reader } = viewer;
  const memo4 = /* @__PURE__ */ new Map();
  const values = /* @__PURE__ */ new Map();
  let passages;
  let inOrder = [];
  const all = () => {
    if (!passages) {
      const chunks = known ?? Object.values(readIndexFile(indexPath(store, L.c.id))?.files ?? {}).flatMap((e) => e.chunks ?? []);
      inOrder = chunks;
      const keys = chunkKeys(L.c, store, chunks);
      passages = new Map(chunks.map((c, i) => [keys[i], c]));
    }
    return passages;
  };
  let meta;
  const contexts = /* @__PURE__ */ new Map();
  const context = (p) => {
    if (!p) return { library: L.c.id };
    let c = contexts.get(p);
    if (!c) contexts.set(p, c = contextOf(p));
    return c;
  };
  const contextOf = (p) => {
    const file = p.loc?.src ?? p.file;
    const m = (meta === void 0 ? meta = metaView(store, L.c.id) : meta)?.docs.get(file);
    all();
    const above = aboveOf2(inOrder, p);
    const within3 = withinOf(inOrder, p);
    return passageContext({ library: L.c.id, path: relTo(L.c.paths, file), heading: p.heading, ...p.loc?.headingPath ? { headingPath: p.loc.headingPath } : {}, ...m?.department ? { department: m.department } : {}, ...m?.class ? { documentClass: m.class } : {}, ...above !== void 0 ? { above } : {}, ...within3 ? { within: within3 } : {} });
  };
  let keyOfPassage;
  const spansOf = (p, head = false) => {
    keyOfPassage ??= new Map([...all()].map(([k, c2]) => [c2, k]));
    let mine = passageSpans.get(guarding2.policy);
    if (!mine) passageSpans.set(guarding2.policy, mine = /* @__PURE__ */ new Map());
    const c = context(p);
    const id = JSON.stringify([keyOfPassage.get(p), head, reader.point, reader.role ?? "", c]);
    let v = mine.get(id);
    if (!v) {
      if (mine.size >= PASSAGES_KEPT) mine.clear();
      mine.set(id, v = maskedSpans(guarding2, reader, head ? p.heading : p.text, head ? beside(c) : c));
    }
    return v;
  };
  const valuesOf = (k) => {
    let v = values.get(k);
    if (v) return v;
    const p = all().get(k);
    v = p ? [...spansOf(p, true), ...spansOf(p)].map((x) => squash(x.value)).filter((x) => x.length >= 3) : [];
    values.set(k, v);
    return v;
  };
  const linesIn = (p, piece) => {
    const out = [];
    for (let at = 0; at <= p.text.length; ) {
      const nl = p.text.indexOf("\n", at);
      const end = nl < 0 ? p.text.length : nl;
      if (oneLine(p.text.slice(at, end), 140) === piece) out.push([at, end]);
      at = end + 1;
    }
    return out;
  };
  const masked = (text2, from, to, spans) => {
    const used = [];
    let out = "";
    let at = from;
    for (const x of [...spans].sort((a, b) => a.start - b.start || b.end - a.end)) {
      if (x.end <= at || x.start >= to) continue;
      if (x.start >= at) {
        out += text2.slice(at, x.start) + `[${x.class.toUpperCase()}:${x.kind}]`;
        used.push(x);
      }
      at = Math.min(x.end, to);
    }
    out += text2.slice(at, to);
    for (const x of spans) if (x.value.length >= 3 && out.includes(x.value)) {
      out = out.split(x.value).join(`[${x.class.toUpperCase()}:${x.kind}]`);
      used.push(x);
    }
    return { text: out, used };
  };
  const excerpt = (piece, passageKey, source, inHeading = false) => {
    let p = passageKey === void 0 ? void 0 : all().get(passageKey);
    let lines = p && !inHeading ? linesIn(p, piece) : [];
    if (!inHeading && !lines.length) for (const q of all().values()) {
      const found = linesIn(q, piece);
      if (found.length) {
        p = q;
        lines = found;
        break;
      }
    }
    if (!p || !inHeading && !lines.length) return "[WITHHELD]";
    const spans = spansOf(p);
    if (spans.some((x) => x.kind === "withheld")) return "[WITHHELD]";
    let best;
    if (inHeading) {
      const own = masked(piece, 0, piece.length, [...maskedSpans(guarding2, reader, piece, beside(context(p))), ...spans.map((x) => ({ ...x, start: -1, end: -1 }))]);
      best = own.used.length ? own : void 0;
    } else for (const [a, b] of lines) {
      const m = masked(p.text, a, b, spans);
      if (m.used.length && (!best || m.used.length > best.used.length)) best = m;
    }
    if (!best) return piece;
    const counts = {};
    for (const x of best.used) {
      const k = counts[x.class] ??= {};
      k[x.kind] = (k[x.kind] ?? 0) + 1;
    }
    guarding2.tally.add(source, { masked: counts, blocked: 0 });
    return oneLine(best.text, 160);
  };
  const hidden = (id, depth = 0) => {
    const known2 = memo4.get(id);
    if (known2 !== void 0) return known2;
    memo4.set(id, 0);
    const e = L.g.entities[id];
    if (!e) return 0;
    const names = [e.name, ...e.aliases ?? []];
    let h = names.some((n3) => maskedSpans(guarding2, reader, n3, context()).length > 0) ? 1 : 0;
    if (!h) {
      const mine = names.map(squash).filter((n3) => n3.length >= 3);
      outer: for (const k of L.g.mentions[id] ?? []) for (const v of valuesOf(k)) {
        if (mine.some((n3) => n3.includes(v) || n3.length >= 5 && v.includes(n3) && (/\d/.test(n3) || n3.length * 2 >= v.length))) {
          h = 1;
          break outer;
        }
      }
    }
    if (!h && e.kind === "topic" && depth < 12 && (L.adj.get(id) ?? []).some((r) => r.kind === "part_of" && r.src === id && hidden(r.dst, depth + 1) > 0)) h = 2;
    memo4.set(id, h);
    return h;
  };
  const opaque = (id) => `${L.c.id}:entity-${createHmac("sha256", key ??= randomBytes3(32)).update(id).digest("hex").slice(0, 12)}`;
  return {
    hidden: (id) => hidden(id) > 0,
    excerpt,
    id: (id) => hidden(id) ? opaque(id) : id,
    name: (id, name2) => {
      if (hidden(id) !== 1) return name2;
      const shown2 = forReader(guarding2, reader, name2, context(), `graph:${id}`);
      if (shown2 !== null && shown2 !== name2) return shown2;
      guarding2.tally.add(`graph:${id}`, { masked: { secret: { "entity-name": 1 } }, blocked: 0 });
      return "[WITHHELD]";
    },
    edges: (edges) => edges.map((x) => {
      const a = hidden(x.src) > 0;
      const b = hidden(x.dst) > 0;
      if (!a && !b) return x;
      const { evidence: _e, ...rest } = x;
      void _e;
      return { ...rest, src: a ? opaque(x.src) : x.src, dst: b ? opaque(x.dst) : x.dst };
    })
  };
}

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
  const tries = [path20.posix.normalize(clean.replace(/^\.\//, ""))];
  if (path20.posix.isAbsolute(clean)) for (const root of L.c.paths) {
    const r = path20.posix.normalize(String(root).replace(/\\/g, "/")).replace(/\/+$/, "");
    if (r && clean.toLowerCase().startsWith(r.toLowerCase() + "/")) tries.push(clean.slice(r.length + 1));
  }
  for (const t of tries) {
    const hit = L.byPath.get(t.toLowerCase());
    if (hit?.length) return hit;
  }
  if (!clean.includes("/")) return L.byFile.get(clean.toLowerCase()) ?? [];
  return [];
}
var edgeOf = (r, s) => ({ src: r.src, dst: r.dst, kind: text(r.kind, 30), weight: r.weight, ...r.evidence ? { evidence: text(s ? s.excerpt(r.evidence, r.chunkKey, `graph:evidence:${r.id}`) : r.evidence, 160) } : {} });
var shielded = (v, s) => ({ ...v, graph: { nodes: v.graph.nodes.map((n3) => ({ ...n3, id: s.id(n3.id), name: s.name(n3.id, n3.name) })), edges: s.edges(v.graph.edges) } });
var edgeRank = (a, b) => (KIND_PRIORITY[b.kind] ?? 0) - (KIND_PRIORITY[a.kind] ?? 0) || b.weight - a.weight || (a.id < b.id ? -1 : 1);
function stateNote(c, g, settingsKey) {
  if (!g) return `${c.id} has no entity graph yet: run nexus-librarian index ${c.id}.`;
  if (g.rulesVersion !== GRAPH_RULES_VERSION || g.settingsKey !== settingsKey) return `the entity graph of ${c.id} was made with other rules or settings: run nexus-librarian index ${c.id} to make it again.`;
  return void 0;
}
function viewFor(L, keys, selfDocs, s) {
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
  const related = [...shared.entries()].map(([di, s2]) => ({ di, n: s2.size })).sort((a, b) => b.n - a.n || (L.g.documents[a.di].rel < L.g.documents[b.di].rel ? -1 : 1)).slice(0, VIEW_RELATED).map((x) => docOf(L, x.di, x.n)).filter((d) => !!d);
  return { graph: { nodes, edges: edges.map((r) => edgeOf(r, s)) }, related };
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
function graphForHits(cfg, store, env, hits, searched, viewer, excluding) {
  const libs = graphLibraries(cfg, env, cfg.corpora.filter((c) => searched.includes(c.id)));
  if (!libs.length) return null;
  const nodes = [];
  const edges = [];
  const related = [];
  const notes = [];
  for (const { c, key: key2 } of libs) {
    let g = loadGraphFile(store, c.id);
    const n3 = stateNote(c, g, key2);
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
    g = graphWithout(g, c, store, idx.chunks, excluding?.dropped(c));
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
    const s = viewer ? shieldOf(L, store, viewer, idx.chunks) : void 0;
    const seen = viewFor(L, keys, selfDocs, s);
    const v = s ? shielded(seen, s) : seen;
    nodes.push(...v.graph.nodes);
    edges.push(...v.graph.edges);
    related.push(...v.related);
  }
  const keepNodes = nodes.sort((a, b) => Number(!!b.hit) - Number(!!a.hit) || (b.mentions ?? 0) - (a.mentions ?? 0)).slice(0, VIEW_HIT_NODES + VIEW_NEIGHBOURS);
  const ids = new Set(keepNodes.map((x) => x.id));
  return { graph: { nodes: keepNodes, edges: edges.filter((e) => ids.has(e.src) && ids.has(e.dst)).slice(0, VIEW_EDGES) }, related: related.sort((a, b) => (b.shared ?? 0) - (a.shared ?? 0) || (a.id < b.id ? -1 : 1)).slice(0, VIEW_RELATED), ...notes.length ? { note: notes.join(" ") } : {} };
}
var libOfId = (libs, ref) => libs.map((l) => l.c).filter((c) => ref.startsWith(c.id + ":")).sort((a, b) => b.id.length - a.id.length)[0];
function entityOf(cfg, store, env, ref, only, viewer) {
  const none = { nodes: [], edges: [], documents: [] };
  const q = String(ref ?? "").trim();
  if (!q || q.length > 300) return none;
  if (OPAQUE_ID.test(q)) return { ...none, withheld: true, note: WITHHELD_ENTITY };
  const libs = graphLibraries(cfg, env, cfg.corpora.filter((c) => !only || only.includes(c.id)));
  const loaded = [];
  const notes = [];
  for (const { c, key: key2 } of libs) {
    const g = loadGraphFile(store, c.id);
    const n3 = stateNote(c, g, key2);
    if (n3) notes.push(n3);
    if (g) loaded.push({ L: prepare(c, g), key: key2 });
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
  const shields = /* @__PURE__ */ new Map();
  const shield = (L2) => {
    if (!viewer) return void 0;
    let s2 = shields.get(L2);
    if (!s2) shields.set(L2, s2 = shieldOf(L2, store, viewer));
    return s2;
  };
  if (found.length > 1) return { ...none, matches: found.slice(0, 10).map((f) => {
    const e2 = f.L.g.entities[f.id];
    const s2 = shield(f.L);
    return { id: s2 ? s2.id(f.id) : f.id, kind: text(e2.kind, 40), name: text(s2 ? s2.name(f.id, e2.name) : e2.name, 100) };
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
  const passageKeys = [];
  for (const k of L.g.mentions[id] ?? []) {
    const info = L.g.chunks[k];
    if (!info) continue;
    perDoc.set(info[0], (perDoc.get(info[0]) ?? 0) + 1);
    if (passages.length < ENTITY_PASSAGES) {
      const d = docOf(L, info[0]);
      if (d) passages.push({ documentId: d.id, heading: text(info[3], 200), lines: `${info[1]}-${info[2]}` });
      passageKeys.push(k);
    }
  }
  const documentCount = self0.nd ?? perDoc.size;
  const documents = [...perDoc.entries()].sort((a, b) => b[1] - a[1] || (L.g.documents[a[0]].rel < L.g.documents[b[0]].rel ? -1 : 1)).slice(0, ENTITY_DOCUMENTS).map(([di, n3]) => docOf(L, di, n3)).filter((d) => !!d);
  const s = shield(L);
  const hide = !!s && s.hidden(id);
  if (s) passages.forEach((p, i) => {
    if (p.heading) p.heading = text(s.excerpt(p.heading, passageKeys[i], `graph:heading:${passageKeys[i]}`, true), 200);
  });
  return { entity: { id: s ? s.id(id) : id, kind: text(self0.kind, 40), name: text(s ? s.name(id, self0.name) : self0.name, 100), mentions: self0.n, ...self0.aliases?.length && !hide ? { aliases: self0.aliases.map((a) => text(a, 100)) } : {}, library: L.c.id, documentCount }, nodes: s ? nodes.map((n3) => ({ ...n3, id: s.id(n3.id), name: s.name(n3.id, n3.name) })) : nodes, edges: s ? s.edges(rels.map((r) => edgeOf(r, s))) : rels.map((r) => edgeOf(r)), documents, ...documents.length < documentCount ? { documentsCut: { listed: documents.length, of: documentCount } } : {}, ...passages.length ? { passages } : {}, ...note ? { note } : {} };
}
function relatedOf(cfg, store, env, target, only, viewer) {
  const none = { found: false, graph: { nodes: [], edges: [] }, related: [] };
  const q = String(target ?? "").trim();
  if (!q || q.length > 600) return none;
  const libs = graphLibraries(cfg, env, cfg.corpora.filter((c) => !only || only.includes(c.id)));
  const loaded = [];
  const notes = [];
  for (const { c, key: key2 } of libs) {
    const g = loadGraphFile(store, c.id);
    const n3 = stateNote(c, g, key2);
    if (n3) notes.push(n3);
    if (g) loaded.push({ L: prepare(c, g), key: key2 });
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
  const many3 = [];
  for (const a of attempts) {
    for (const { L } of loaded) {
      if (a.lib && L.c.id !== a.lib.id) continue;
      const hits = documentsNamed(L, a.rest);
      if (hits.length > 1) {
        for (const i of hits) {
          const d2 = docOf(L, i);
          if (d2 && !many3.some((x) => x.id === d2.id)) many3.push({ id: d2.id, drivePath: d2.drivePath ?? d2.id });
        }
        continue;
      }
      const at = hits[0];
      if (at === void 0) continue;
      const keys = /* @__PURE__ */ new Set();
      for (const [k, info] of Object.entries(L.g.chunks)) if (info[0] === at && (!a.lines || info[1] <= a.lines[1] && info[2] >= a.lines[0])) keys.add(k);
      const s = viewer ? shieldOf(L, store, viewer) : void 0;
      const seen = viewFor(L, keys, /* @__PURE__ */ new Set([at]), s);
      const v = s ? shielded(seen, s) : seen;
      const d = docOf(L, at);
      return { found: true, target: { library: L.c.id, documentId: d.id, ...a.lines ? { passage: `${a.lines[0]}-${a.lines[1]}` } : {} }, graph: v.graph, related: v.related, ...note ? { note } : {} };
    }
  }
  if (many3.length) return { ...none, matches: many3.sort((x, y) => x.id < y.id ? -1 : 1).slice(0, 10), ...note ? { note } : {} };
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
    const key2 = f.slice(0, i).trim();
    const val = f.slice(i + 1).trim();
    const r = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/.exec(val);
    if (r) {
      if (!r[1] && !r[2]) throw new Error(`--meta ${key2}: give a date on at least one side of "..".`);
      out[key2] = { ...r[1] ? { from: r[1] } : {}, ...r[2] ? { to: r[2] } : {} };
      continue;
    }
    const parts = val.split(",").map((x) => x.trim()).filter(Boolean);
    if (!parts.length) throw new Error(`--meta ${key2} has no value.`);
    out[key2] = parts.length === 1 ? parts[0] : parts;
  }
  return out;
}

// src/library.ts
import fs14 from "node:fs";
import path21 from "node:path";
function openToReader(cfg, ids, reader) {
  return reader?.point === "agent" ? ids.filter((id) => cfg.corpora.find((c) => c.id === id)?.sensitive !== true) : [...ids];
}
function shownTo(cfg, hits, g, reader) {
  return hits.flatMap((h) => {
    const c = cfg.corpora.find((x) => x.id === h.corpus);
    const safe = guardHit(h, g, reader, c, h.meta ? fieldLabels(cfg, c) : void 0);
    return safe ? [safe] : [];
  }).map((h, i) => ({ ...h, n: i + 1 }));
}
var canon3 = (p) => {
  try {
    return fs14.realpathSync(p);
  } catch {
    return path21.resolve(p);
  }
};
function isInside(outer, inner) {
  const rel = path21.relative(outer, inner);
  return rel === "" || !rel.startsWith("..") && !path21.isAbsolute(rel);
}
function resolveScope(cfg, cwd = process.cwd(), all = false) {
  if (cfg.allowedCorpora) return { corpora: cfg.corpora, reason: "all" };
  const own = cfg.corpora.filter((c) => !c.builtin);
  if (all) return { corpora: cfg.corpora, reason: "all" };
  const here = canon3(cwd);
  const rooted = own.filter((c) => c.root && !c.everywhere && isInside(canon3(c.root), here)).sort((a, b) => canon3(b.root).length - canon3(a.root).length);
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
function planJson(plan, hidden = /* @__PURE__ */ new Set()) {
  return { searched: plan.searched.map((c) => c.id), notSearched: plan.notSearched.map((c) => ({ id: c.id, ...hidden.has(c.id) ? { sensitive: true } : c.root ? { root: c.root } : {}, ...c.builtin ? { builtin: true } : {} })) };
}
var WEAK_COVER = 0.9;
var BETTER_MARGIN = 0.15;
var BETTER_MIN_COVER = 0.6;
var ALSO_MIN_COVER = 0.9;
function betterElsewhere(cfg, store, env, query, hits, plan, excluding) {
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
      h = search({ ...c, semantic: false }, query, 3, store, env, void 0, excluding?.dropped(c))[0];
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
      merged.push(...search(opts.lexical ? { ...p, semantic: false } : p, query, handOn(p, k, take), store, env, mo, opts.excluding?.dropped(c)));
    }
    const ranked = merged.sort((a, b) => b.score - a.score);
    const sorted2 = opts.refine ? opts.refine(ranked) : ranked;
    const kept3 = opts.perFile ? sorted2.filter((h, i) => sorted2.slice(0, i).filter((x) => x.file === h.file).length < opts.perFile) : sorted2;
    const found = kept3.slice(0, k).map((h, i) => ({ ...h, n: i + 1 }));
    return opts.reader ? shownTo(cfg, found, opts.guarding ?? guarding(env, opts.cwd), opts.reader) : found;
  };
  const searchAsync2 = async (query, opts = {}) => {
    const g = opts.guarding ?? guarding(env, opts.cwd);
    const out = (r) => {
      const hits = opts.reader ? shownTo(cfg, r.hits, g, opts.reader) : r.hits;
      const redaction = noticeOf(g);
      return { ...r, hits, ...redaction ? { redaction } : {} };
    };
    const k = Math.max(1, Math.min(opts.k ?? 6, 20));
    const merged = [];
    const extras = [];
    const notes = [];
    const ctx = { queries: /* @__PURE__ */ new Map(), guarding: g, ...lo.local ? { local: lo.local } : {} };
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
      const r = await searchAsync(opts.lexical ? { ...p, semantic: false } : p, cfg, query, handOn(p, k, take), store, env, ctx, mo, opts.excluding?.dropped(c));
      merged.push(...r.hits);
      if (r.extra) extras.push(...r.extra);
      if (r.note) notes.push(r.note);
    }
    if (none.length) notes.push(`Not searched because the metadata filter cannot apply (no metadata block): ${none.join(", ")}.`);
    if (unread.length) notes.push(`No document of ${unread.join(", ")} has its metadata read yet, so the metadata filter matched nothing there: run nexus-librarian index.`);
    const ranked = merged.sort((a, b) => b.score - a.score);
    const sorted2 = opts.refine ? opts.refine(ranked) : ranked;
    const perFileCut = (list3) => opts.perFile ? list3.filter((h, i) => list3.slice(0, i).filter((x) => x.file === h.file).length < opts.perFile) : list3;
    const kept3 = perFileCut(sorted2);
    if (rr.kind === "none") return out({ hits: kept3.slice(0, k).map((h, i) => ({ ...h, n: i + 1 })), ...notes.length ? { note: notes.join(" ") } : {} });
    const rk = await rerankHits(rr, query, kept3, k, { env, guarding: g, ...opts.refine ? { perDocument: { candidates: perFileCut(ranked), reduce: opts.refine } } : {}, ...opts.lexical ? { lexical: true } : {}, ...extras.length ? { extra: extras.sort((a, b) => b.score - a.score) } : {}, ...lo.rerankFetch ? { fetchFn: lo.rerankFetch } : {}, ...lo.local ? { local: lo.local } : {} });
    if (rk.note) notes.push(rk.note);
    return out({ hits: rk.hits, ...notes.length ? { note: notes.join(" ") } : {}, rerank: rk.info });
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
    graph: (hits, plan, viewer, excluding) => graphForHits(cfg, store, env, hits, plan.searched.map((e) => e.id), viewer, excluding),
    exclusion: (names, opts = {}) => resolveExclusion(cfg, env, names, pick(opts), opts.reader, opts.guarding ?? guarding(env, opts.cwd)),
    entity: (ref, only, viewer) => entityOf(cfg, store, env, ref, only, viewer),
    related: (target, only, viewer) => relatedOf(cfg, store, env, target, only, viewer),
    plan: (opts = {}) => planSearch(cfg, opts),
    better: (query, hits, plan, excluding) => betterElsewhere(cfg, store, env, query, hits, plan, excluding),
    pending: (plan, excluding) => plan.searched.flatMap((p) => {
      const c = cfg.corpora.find((x) => x.id === p.id);
      if (!c) return [];
      const idx = buildIndex(c, store);
      const n3 = pendingWithout(cfg, env, c, { pending: idx.pending, total: idx.extractTotal }, excluding?.dropped(c), (f, e) => {
        try {
          const st = fs14.statSync(f);
          return st.mtimeMs === e.mtimeMs && st.size === e.size;
        } catch {
          return false;
        }
      });
      return n3.pending > 0 ? [{ corpus: c.id, ...n3 }] : [];
    }),
    // (0.13.0) a caller that names no `k` gets `answer.passages` passages; without that setting nothing changes
    ask: async (query, o) => {
      const reads2 = answerReads(cfg.answer);
      const asked = o?.k === void 0 && reads2.passagesSet ? { ...o, k: reads2.passages } : o;
      const { reader, ...opts } = asked ?? {};
      const g = opts.guarding ?? guarding(env, opts.cwd);
      const found = await searchAsync2(query, { ...opts, guarding: g });
      const hits = reader ? shownTo(cfg, found.hits, g, reader) : found.hits;
      const plan = planSearch(cfg, opts);
      let better = betterElsewhere(cfg, store, env, query, found.hits, plan, opts.excluding);
      if (better && !openToReader(cfg, [better.corpus], reader).length) better = null;
      const sens = plan.searched.some((p) => cfg.corpora.find((c) => c.id === p.id)?.sensitive === true);
      const blocked = sens && cfg.answer?.provider === "openai-compatible" && !isPrivateEndpoint(cfg.answer.baseUrl);
      const stored = new Map(found.hits.map((h) => [sourceKey(h), h]));
      let answer2 = await answer(query, hits, blocked ? { ...cfg.answer, provider: "extractive" } : cfg.answer, env, fetch, plan.searched.map((c) => c.id), { guarding: g, contextFor: (h) => hitContext(h, cfg.corpora.find((c) => c.id === h.corpus)), storedFor: (h) => stored.get(sourceKey(h)) ?? h, ...reader ? { reader } : {}, ...reader?.point === "agent" ? {} : { mapBack: true }, ...reader?.point === "person" ? { ownQuestion: false } : {} });
      if (reader) answer2 = found.hits.length && !hits.length ? { text: withheldSentence(g), mode: "extractive", sources: [] } : answer2.mode === "extractive" ? { ...answer2, text: composed(g, reader, answer2.text) } : { ...answer2, text: forReader(g, reader, answer2.text, {}, "answer") ?? withheldSentence(g) };
      if (blocked) answer2 = { ...answer2, note: "a library searched here is marked sensitive and the answer model is not on this machine or a private network, so no passage was sent to it; showing the extracted passages" };
      const redaction = noticeOf(g);
      return { hits, plan, better, ...found.note ? { note: found.note } : {}, ...found.rerank ? { rerank: found.rerank } : {}, answer: redaction ? { ...answer2, redaction } : answer2, ...redaction ? { redaction } : {} };
    }
  };
}
var sourceLine = (s) => s.cite ? `[${s.n}] ${s.cite}` : `[${s.n}] ${s.rel}${s.heading ? " \u203A " + s.heading : ""}:${s.start}-${s.end}`;
function answerForReader(a, g, reader) {
  const sources2 = a.sources.map((s) => ({ ...s, rel: forReader(g, reader, s.rel) ?? "[WITHHELD]" }));
  return { text: formatAnswer({ ...a, sources: sources2 }), parts: [...a.mode === "extractive" ? a.text.split("\n") : [], ...sources2.map((s) => sourceLine(s))] };
}
function formatAnswer(a) {
  const src = a.sources.map((s) => sourceLine(s)).join("\n");
  return `${a.text}${a.note ? `

(${a.note})` : ""}${a.redaction ? `

(${a.redaction.sentence})` : ""}${src ? `

Sources
${src}` : ""}`;
}

// src/perDocument.ts
import path22 from "node:path";
var docStem = (rel) => {
  const x = path22.extname(rel);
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
    const kept3 = [];
    for (const h of hits) {
      const key2 = `${h.corpus}\0${byStem ? stemOf(h.rel) : h.rel}`;
      const first = primary.get(key2) ?? (primary.set(key2, h.rel), h.rel);
      if (h.rel !== first) {
        const l = siblings.get(key2) ?? [];
        if (!l.includes(h.rel)) l.push(h.rel);
        siblings.set(key2, l);
        continue;
      }
      const c = taken.get(key2) ?? 0;
      if (c >= n3) continue;
      taken.set(key2, c + 1);
      kept3.push({ h, key: key2 });
    }
    return kept3.map(({ h, key: key2 }) => {
      const also = siblings.get(key2);
      return also?.length ? { ...h, alsoIn: [...also] } : h;
    });
  };
}
var poolFor = (k, perDocument) => Math.min(Math.max(k, 1) * 3 * Math.max(1, perDocument ?? 1), 60);

// src/graphBuild.ts
import crypto6 from "node:crypto";
import path23 from "node:path";
var TOPIC_KIND = "topic";
var DOC_KIND = "document";
var TERM_KIND = "term";
var IDENT_KINDS = /* @__PURE__ */ new Set(["standard", "document", "part"]);
var COMENTION_PER_PASSAGE = 12;
var DICT_GROUP = 300;
var PLURAL = "(?:es|s)?";
var ABBR_NAME = /^[A-Z][A-Z0-9/.&-]{1,11}$/;
var sha1 = (...parts) => {
  const h = crypto6.createHash("sha1");
  for (const p of parts) h.update(p).update("\0");
  return h.digest("hex");
};
var escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var Tally2 = class {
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
function mergeGraph(corpus, docs, textOf, s, meta) {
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
      e = { id, kind, name: name2, aliases: /* @__PURE__ */ new Set(), keys: /* @__PURE__ */ new Set(), t: new Tally2(), n: 0 };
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
      r = { id, kind, src: a, dst: b, weight: 1, t: new Tally2(), evidence, chunkKey: chunkKey2 };
      rels.set(id, r);
    }
    if (kind !== "part_of") r.t.add(gi, ci);
  };
  const ev = (key2, pos) => {
    const t = textOf(key2);
    if (!t) return "";
    const a = t.lastIndexOf("\n", pos - 1) + 1;
    const b = t.indexOf("\n", pos);
    return oneLine(t.slice(a, b < 0 ? t.length : b), 140);
  };
  const mentionOf = (e, key2, gi, ci) => {
    if (!e.keys.has(key2)) {
      e.keys.add(key2);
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
    const joined = t.startsWith("/") ? t.slice(1) : path23.posix.join(path23.posix.dirname(fromRel), t);
    const norm = path23.posix.normalize(joined);
    if (norm.startsWith("../") || norm === ".." || path23.posix.isAbsolute(norm)) return void 0;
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
    const bare2 = forms.find((f) => f === standardBase(f));
    const display = bare2 ?? (forms.length === 1 ? forms[0] : standardBase(forms[0]));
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
    let key2 = termKey(f.name);
    const redirect = ABBR_NAME.test(f.name) ? abbrOf.get(f.name) : void 0;
    if (redirect && redirect !== key2) key2 = redirect;
    const t = terms.get(key2) ?? { name: redirect ? terms.get(redirect)?.name ?? f.name : f.name, aliases: /* @__PURE__ */ new Set() };
    terms.set(key2, t);
    if (f.name !== t.name) t.aliases.add(f.name);
    for (const a of f.aliases ?? []) t.aliases.add(a);
  }
  const dictNames = [];
  const dictAbbr = /* @__PURE__ */ new Map();
  const formKey = /* @__PURE__ */ new Map();
  const addForm = (key2, form) => {
    if (ABBR_NAME.test(form)) {
      if (!dictAbbr.has(form)) dictAbbr.set(form, key2);
    } else if (form.length >= 3 && !/^\d+$/.test(form)) {
      dictNames.push({ key: key2, form });
      if (!formKey.has(termKey(form))) formKey.set(termKey(form), key2);
    }
  };
  for (const [key2, t] of terms) {
    addForm(key2, t.name);
    for (const a of t.aliases) addForm(key2, a);
  }
  const nameRx = [];
  dictNames.sort((a, b) => b.form.length - a.form.length || (a.form < b.form ? -1 : 1));
  for (let i = 0; i < dictNames.length; i += DICT_GROUP) nameRx.push(new RegExp(`(?<![\\p{L}\\p{N}])(?:${dictNames.slice(i, i + DICT_GROUP).map((x) => escapeRx(x.form).replace(/\s+/g, "\\s+")).join("|")})${PLURAL}(?![\\p{L}\\p{N}])`, "giu"));
  const abbrKeys = [...dictAbbr.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  const abbrRx = [];
  for (let i = 0; i < abbrKeys.length; i += DICT_GROUP) abbrRx.push(new RegExp(`(?<![\\p{L}\\p{N}])(?:${abbrKeys.slice(i, i + DICT_GROUP).map(escapeRx).join("|")})(?![\\p{L}\\p{N}])`, "gu"));
  const termEnt = (key2) => {
    const t = terms.get(key2);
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
      const key2 = dictAbbr.get(m[0]);
      if (key2) out.push({ key: key2, pos: m.index ?? 0 });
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
      const kept4 = [];
      for (const h of path0) {
        const n3 = cleanName(joinSpaced(h));
        if (n3 && !looksLikePerson(n3) && !isRunningLine(n3) && !rep.has(foldText(n3)) && numberOf(n3, nh) === void 0) kept4.push(n3);
      }
      if (!kept4.length) return void 0;
      const pkey = kept4.join("");
      const got = topicIdByPath.get(pkey);
      if (got) return got;
      const id = `${corpus}:${TOPIC_KIND}:${slug(primary.rel.replace(/\.[^.]+$/, "") + " " + kept4.join(" ")) || "u-" + sha1(primary.rel, pkey).slice(0, 10)}`;
      const e = getEnt(TOPIC_KIND, kept4[kept4.length - 1], id);
      topicIdByPath.set(pkey, e.id);
      const parent = kept4.length > 1 ? topicFor(kept4.slice(0, -1), rep, nh) : own;
      if (parent) addRel("part_of", e.id, parent, "", "", gi, 0);
      const num2 = /^(?:section\s+|clause\s+)?(\d{1,3}(?:\.\d{1,3}){0,4})[.)]?\s/i.exec(kept4[kept4.length - 1]);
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
          const key2 = numberOf(cleanName(joinSpaced(h)), nh);
          if (key2 !== void 0) {
            const g2 = numberIndex.get(key2);
            mentionOf(g2 !== void 0 ? docEnt(g2) : getEnt(DOC_KIND, key2), c.k, gi, ci);
          }
        }
        for (const f of c.f) {
          if (f.kind === TERM_KIND && f.def) {
            const key2 = termKey(f.name);
            const redirect = ABBR_NAME.test(f.name) ? abbrOf.get(f.name) : void 0;
            const k2 = terms.has(redirect ?? key2) ? redirect ?? key2 : key2;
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
          const tx = textOf(c.k);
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
        for (let i = 0; i < named.length; i++) for (let j2 = i + 1; j2 < named.length; j2++) addRel("related_to", named[i].ent.id, named[j2].ent.id, c.k, ev(c.k, named[i].pos), gi, ci);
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
  const kept3 = new Set(keepEnts.map((e) => e.id));
  keepEnts.sort((a, b) => a.id < b.id ? -1 : 1);
  let relList = [...rels.values()].filter((r) => kept3.has(r.src) && kept3.has(r.dst));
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
    const list3 = keys.length > s.maxMentions ? keys.slice(0, s.maxMentions) : keys;
    if (list3.length < keys.length) cappedEntities++;
    entities[e.id] = { kind: e.kind, name: e.name, ...e.aliases.size ? { aliases: [...e.aliases].sort() } : {}, n: e.n, ...list3.length < keys.length ? { nd: e.t.documents() } : {}, ...e.doc !== void 0 ? { doc: e.doc } : {} };
    if (list3.length) {
      mentions[e.id] = list3;
      mentionTotal += list3.length;
      for (const k of list3) mentionKeys.add(k);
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
  return [...by.entries()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map(([rel, list3]) => ({ rel, chunks: list3 }));
}
function inputKeyOf(settingsKey, docs) {
  return sha1(String(GRAPH_VERSION), String(GRAPH_RULES_VERSION), settingsKey, ...docs.flatMap((d) => [d.rel, d.sig]));
}
var docSignature = (list3) => sha1(...list3.map((x) => x.key));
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
import fs15 from "node:fs";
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
    return fs15.statSync(file).isFile() ? file : void 0;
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
  if (r.withheld) return oneLine(r.note ?? "", 300);
  if (!e) return [`No entity "${q}" in the libraries searched.`, ...r.note ? [oneLine(r.note, 300)] : []].join("\n");
  const nameOf2 = new Map(r.nodes.map((x) => [x.id, `${oneLine(x.kind, 30)} ${oneLine(x.name, 80)}`]));
  const lines = [`${oneLine(e.kind, 30)}  ${oneLine(e.name, 100)}  (${oneLine(e.id, 200)})`];
  if (e.aliases?.length) lines.push(`  also written: ${e.aliases.map((a) => oneLine(a, 80)).join(", ")}`);
  const total = e.documentCount ?? r.documents.length;
  lines.push(`  named in ${e.mentions ?? 0} ${e.mentions === 1 ? "passage" : "passages"}${total ? ` of ${n2(total)} ${total === 1 ? "document" : "documents"}` : ""}`);
  if (r.edges.length) lines.push(`  connected to: ${neighbours(e.id, r.edges).slice(0, 12).map((x) => `${nameOf2.get(x.id) ?? "?"} (${x.kinds.length === 1 ? `${oneLine(x.kinds[0], 30)}${x.total > 1 ? `, ${x.total}` : ""}` : `${x.kinds.map((k) => oneLine(k, 30)).join(", ")}; ${x.total} in all`})`).join("; ")}`);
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
  guarding,
  alreadyMasked,
  composed,
  guardPrinted,
  forReader,
  redactStrings,
  guardDocuments,
  policyInForce,
  formatPolicyInForce,
  hiddenLibraries,
  withoutFolders,
  redactText,
  listRedactionRules,
  testRedactionRule,
  noticeOf,
  withheldSentence,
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
  embedParts,
  readVectors,
  quantizeInt8,
  encodeRow,
  writeVectors,
  rewriteMeta,
  vectorCompat,
  neuralHealth,
  resetNeuralHealth,
  passageContexts,
  neuralNote,
  fallbackLabel,
  neuralReport,
  probeNeural,
  rateLimitLine,
  embedIndex,
  excludeProblem,
  unknownLine,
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
  openToReader,
  isInside,
  resolveScope,
  planSearch,
  describePlan,
  planJson,
  openLibrary,
  answerForReader,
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
//# sourceMappingURL=chunk-QIXA45G5.js.map
