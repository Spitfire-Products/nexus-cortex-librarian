import {
  formatOfExt,
  formatSwitchedOff,
  isExtractExt,
  resolveExtractConfig
} from "./chunk-5BM2ABLE.js";

// src/metaConfig.ts
import { createHash } from "node:crypto";
var READER_VERSION = 2;
var INTERPRET_VERSION = 6;
var DEFAULT_SOURCES = ["sidecar", "header", "page1"];
var SOURCE_NAMES = ["sidecar", "header", "page1"];
var RESERVED = /* @__PURE__ */ new Set(["provenance", "placeholders", "raw", "patternMiss", "blank_template", "revisionIsDefault"]);
var DEFAULT_FIELDS = [
  { name: "doc_id", type: "string", labels: ["Process No", "Document No", "Doc No", "Doc ID", "Document ID", "Process ID", "Procedure No", "SOP No", "Form No", "Control No", "Record No", "Document Control No"] },
  { name: "title", type: "string", labels: ["Title", "Document Title", "Process Title", "Procedure Title", "Document Name", "Subject"] },
  { name: "class", type: "string", labels: ["Class", "Document Class", "Document Type", "Doc Type", "Doc Class", "Type", "Category"] },
  { name: "department", type: "string", labels: ["Department", "Dept", "Owning Department", "Responsible Department"] },
  { name: "revision", type: "revision", labels: ["Revision", "Rev", "Rev Level", "Revision Level", "Rev No", "Revision No", "Revision Letter", "Rev Letter"] },
  { name: "effective_date", type: "date", labels: ["Effective Date", "Effective", "Eff Date", "Date Effective", "Effective On"] },
  { name: "revised_date", type: "date", labels: ["Revised Date", "Revision Date", "Rev Date", "Date Revised", "Last Revised", "Last Revision", "Last Updated", "Revised"] },
  { name: "issued_date", type: "date", labels: ["Issued", "Issue Date", "Date Issued", "Issued Date", "Original Issue Date", "Date of Issue"] },
  { name: "issued_by", type: "string", labels: ["Issued By", "Issuer", "Author", "Prepared By", "Originator", "Written By", "Created By"] },
  { name: "approved", type: "string", labels: ["Approved", "Approved By", "Approver", "Approval"] },
  { name: "owner", type: "string", labels: ["Owner", "Process Owner", "Document Owner", "Responsible", "Responsible Person", "Owned By"] },
  { name: "replaces", type: "string", labels: ["Replaces", "Supersedes", "Supercedes", "Replaces Document", "Supersedes Document"] },
  { name: "status", type: "string", labels: ["Status", "Document Status", "Doc Status", "Approval Status"] }
];
var DEFAULT_FIELD_NAMES = DEFAULT_FIELDS.map((f) => f.name);
var DEFAULT_STATUS_MAP = {
  "draft": "draft",
  "in draft": "draft",
  "working draft": "draft",
  "in review": "in_review",
  "under review": "in_review",
  "review": "in_review",
  "pending review": "in_review",
  "pending approval": "in_review",
  "effective": "effective",
  "active": "effective",
  "current": "effective",
  "released": "effective",
  "in force": "effective",
  "superseded": "superseded",
  "obsolete": "superseded",
  "retired": "superseded",
  "withdrawn": "superseded",
  "cancelled": "superseded",
  "canceled": "superseded"
};
var DEFAULT_CLASS_MAP = {
  "qms": "QMS",
  "sop": "SOP",
  "standard operating procedure": "SOP",
  "work instruction": "work instruction",
  "work instructions": "work instruction",
  "wi": "work instruction",
  "form": "form",
  "forms": "form",
  "guide": "guide",
  "guideline": "guide",
  "guidelines": "guide"
};
function normLabel(s) {
  return s.normalize("NFKC").toLowerCase().replace(/№/g, " no ").replace(/#/g, " no ").replace(/[_\-–—.:：]/g, " ").replace(/\s+/g, " ").trim().replace(/\b(?:number|num|nr)\b/g, "no").replace(/\s+/g, " ").trim();
}
var keyOf = (s) => s.normalize("NFKC").toLowerCase().replace(/[_\s]+/g, " ").trim();
var esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function labelSource(norm) {
  const parts = norm.split(" ").filter(Boolean).map((t) => t === "no" ? "(?:no|number|num|nr|#|\u2116)" : esc(t));
  return parts.join("(?:\\.[\\s\\-\u2013\u2014_]*|[\\s\\-\u2013\u2014_]+)") + "\\.?";
}
var isObj = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
var strList = (x) => Array.isArray(x) ? x.filter((v) => typeof v === "string" && v.trim() !== "") : void 0;
var strMap = (x) => {
  if (!isObj(x)) return void 0;
  const out = {};
  for (const [k, v] of Object.entries(x)) if (typeof v === "string" && v.trim() !== "") out[k] = v;
  return out;
};
var FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
function cleanMetadataBlock(raw) {
  if (raw === void 0 || raw === null) return void 0;
  if (raw === false) return false;
  if (raw === true) return {};
  if (!isObj(raw)) return { _problems: ['"metadata" must be an object (or true / false); the defaults are used'] };
  const problems = [...strList(raw["_problems"]) ?? []];
  const out = {};
  const known = /* @__PURE__ */ new Set(["sources", "fields", "placeholders", "defaultPlaceholders", "statusMap", "classMap", "dateOrder", "_problems"]);
  for (const k of Object.keys(raw)) if (!known.has(k)) problems.push(`unknown key "${k}" in the metadata block (ignored)`);
  if (raw["sources"] !== void 0) {
    const l = strList(raw["sources"]);
    if (!l) problems.push('"sources" must be a list of source names (ignored)');
    else {
      const ok = l.filter((s) => SOURCE_NAMES.includes(s));
      for (const s of l) if (!SOURCE_NAMES.includes(s)) problems.push(`unknown source "${s}" (use sidecar, header or page1)`);
      out.sources = [...new Set(ok)];
    }
  }
  if (raw["fields"] !== void 0) {
    if (!isObj(raw["fields"])) problems.push('"fields" must be an object (ignored)');
    else {
      const fields = {};
      for (const [name, v] of Object.entries(raw["fields"])) {
        if (!FIELD_NAME.test(name) || RESERVED.has(name)) {
          problems.push(`field name "${name.slice(0, 40)}" is not allowed (letters, digits and _, starting with a letter; not provenance, placeholders, raw, patternMiss, blank_template or revisionIsDefault)`);
          continue;
        }
        if (v === false) {
          fields[name] = false;
          continue;
        }
        if (!isObj(v)) {
          problems.push(`field "${name}" must be an object or false (ignored)`);
          continue;
        }
        const f = {};
        const labels = strList(v["labels"]);
        const add = strList(v["addLabels"]);
        if (v["labels"] !== void 0 && !labels) problems.push(`field "${name}": "labels" must be a list of texts (ignored)`);
        if (labels) f.labels = labels;
        if (add) f.addLabels = add;
        if (typeof v["pattern"] === "string" && v["pattern"] !== "") f.pattern = v["pattern"];
        else if (v["pattern"] !== void 0) problems.push(`field "${name}": "pattern" must be a non-empty text (ignored)`);
        if (v["type"] !== void 0) {
          if (v["type"] === "string" || v["type"] === "date" || v["type"] === "revision") f.type = v["type"];
          else problems.push(`field "${name}": type must be string, date or revision (ignored)`);
        }
        if (v["patternMode"] !== void 0) {
          if (v["patternMode"] === "require" || v["patternMode"] === "prefer") f.patternMode = v["patternMode"];
          else problems.push(`field "${name}": patternMode must be require or prefer (ignored)`);
        }
        if (v["unlabelled"] !== void 0) {
          if (v["unlabelled"] !== "first-cell") problems.push(`field "${name}": unlabelled must be "first-cell" (ignored)`);
          else if (name !== "doc_id" && name !== "title") problems.push(`field "${name}": unlabelled is only for doc_id and title (ignored)`);
          else f.unlabelled = "first-cell";
        }
        fields[name] = f;
      }
      out.fields = fields;
    }
  }
  if (raw["placeholders"] !== void 0) {
    const l = strList(raw["placeholders"]);
    if (l) out.placeholders = l;
    else problems.push('"placeholders" must be a list of texts (ignored)');
  }
  if (raw["defaultPlaceholders"] !== void 0) {
    if (typeof raw["defaultPlaceholders"] === "boolean") out.defaultPlaceholders = raw["defaultPlaceholders"];
    else problems.push('"defaultPlaceholders" must be true or false (ignored)');
  }
  for (const m of ["statusMap", "classMap"]) if (raw[m] !== void 0) {
    const x = strMap(raw[m]);
    if (x) out[m] = x;
    else problems.push(`"${m}" must be an object of texts (ignored)`);
  }
  if (raw["dateOrder"] !== void 0) {
    if (raw["dateOrder"] === "mdy" || raw["dateOrder"] === "dmy" || raw["dateOrder"] === "ymd") out.dateOrder = raw["dateOrder"];
    else problems.push('"dateOrder" must be mdy, dmy or ymd (ignored)');
  }
  if (problems.length) out._problems = problems;
  return out;
}
var collapse = (s) => s.replace(/\s+/g, " ").trim();
var DATE_TOKEN = "(?:mmmm|mmm|mon|mm|dd|yyyy|yy|day|month|year|m|d|y)";
var DATE_SEP = "[\\s/.,\\-\u2013\u2014]+";
var DATE_TEMPLATE = new RegExp(`^${DATE_TOKEN}(?:${DATE_SEP}${DATE_TOKEN})+$`, "i");
var DATE_WORD = /^(?:date|day|month|year|mm|dd|yy|yyyy)$/i;
var BUILTIN = [
  { source: "empty or only dashes and dots", test: (v) => /^[\s\-–—_.…?]*$/.test(v) },
  { source: "zero-only number (000, 0-000)", test: (v, t) => t !== "revision" && /^[0\s\-–—./_]*0[0\s\-–—./_]*$/.test(v) },
  { source: "XXX / ### / ___ style fill", test: (v, t) => {
    const core = v.replace(/[\s\-–—./]/g, "");
    return /^[x#_?*]+$/i.test(core) && (core.length >= 2 || t !== "revision");
  } },
  { source: "TBD, TBA, TBC, N/A, none, nil", test: (v) => /^(?:tbd|tba|tbc|n\s*\/\s*a|n\.a\.?|na|none|nil|null|not applicable|not assigned|unassigned)$/i.test(v) },
  { source: "date template (MM/DD/YYYY, MM/DAY/YEAR ...)", test: (v) => DATE_TEMPLATE.test(v) || DATE_WORD.test(v) || /^0{1,4}[/.\-]0{1,2}[/.\-]0{1,4}$/.test(v) },
  { source: "{{template}} text", test: (v) => /\{\{[^}]*\}\}/.test(v) },
  { source: "[bracketed], {braced} or <angle> text as the whole value", test: (v) => /^\[[^\]]*\]$/.test(v) || /^\{[^}]*\}$/.test(v) || /^<[^>]*>$/.test(v) },
  { source: 'a Word content-control prompt ("Click or tap here to enter text")', test: (v) => /^(?:click (?:or tap )?(?:here )?to (?:enter|choose|select)\b.*|choose an item\.?|enter (?:text|a date|date|name|number)\b.*|type (?:here|text)\b.*|insert (?:text|date|name|number)\b.*)$/i.test(v) }
];
function userRule(text, problems) {
  const m = /^\/(.+)\/([a-z]*)$/s.exec(text);
  if (m) {
    try {
      const re = new RegExp(m[1], m[2].includes("i") ? m[2] : m[2] + "i");
      return { source: text, test: (v) => re.test(v) };
    } catch {
      problems.push(`the placeholder ${text.slice(0, 60)} is not a valid regular expression (ignored)`);
      return null;
    }
  }
  const lit = collapse(text).toLowerCase();
  if (!lit) return null;
  return { source: text, test: (v) => collapse(v).toLowerCase() === lit };
}
function resolveMetadata(cfg, corpus) {
  const own = cleanMetadataBlock(corpus.metadata);
  const top = cleanMetadataBlock(cfg.metadata);
  if (own === false) return null;
  if (own === void 0 && (top === void 0 || top === false || corpus.builtin === true)) return null;
  const key = JSON.stringify([top === false ? null : top, own ?? null]);
  const hit = resolved.get(key);
  if (hit) return hit;
  const r = resolveBlocks(top === false ? void 0 : top, own);
  resolved.set(key, r);
  while (resolved.size > 32) {
    const o = resolved.keys().next().value;
    if (o === void 0) break;
    resolved.delete(o);
  }
  return r;
}
var resolved = /* @__PURE__ */ new Map();
function resolveBlocks(top, own) {
  const problems = [...top?._problems ?? [], ...own?._problems ?? []];
  const { rm, dateEligible } = resolveCore(top, own, false, problems);
  if (dateEligible) rm.dateFallback = resolveCore(top, own, true, []).rm;
  return rm;
}
function resolveCore(top, own, withDate, problems) {
  const sources = own?.sources ?? top?.sources ?? [...DEFAULT_SOURCES];
  const dateOrder = own?.dateOrder ?? top?.dateOrder ?? "mdy";
  const names = [...DEFAULT_FIELD_NAMES];
  for (const src of [top?.fields, own?.fields]) for (const n of Object.keys(src ?? {})) if (!names.includes(n)) names.push(n);
  const fields = [];
  let dateEligible = false;
  for (const name of names) {
    const t = top?.fields?.[name];
    const o = own?.fields?.[name];
    const def = DEFAULT_FIELDS.find((f) => f.name === name);
    if (o === false || o === void 0 && t === false) continue;
    const tt = typeof t === "object" ? t : void 0;
    const oo = typeof o === "object" ? o : void 0;
    const given = oo?.labels ?? tt?.labels;
    const labels = [...given ?? [...def?.labels ?? [], name.replace(/_/g, " ")], ...tt?.addLabels ?? [], ...oo?.addLabels ?? []];
    const type = oo?.type ?? tt?.type ?? def?.type ?? "string";
    if (name === "effective_date" && given === void 0 && type === "date") {
      dateEligible = true;
      if (withDate) labels.push("Date");
    }
    const patternSource = oo?.pattern ?? tt?.pattern;
    let pattern;
    if (patternSource) {
      try {
        pattern = new RegExp(patternSource);
      } catch {
        problems.push(`field "${name}": the pattern is not a valid regular expression (the field is read without it)`);
      }
    }
    const mode = oo?.patternMode ?? tt?.patternMode;
    if (mode === "prefer" && !pattern && patternSource === void 0) problems.push(`field "${name}": patternMode "prefer" has no effect without a pattern`);
    let unlabelled = oo?.unlabelled ?? tt?.unlabelled;
    if (unlabelled && name === "doc_id" && !pattern) {
      problems.push('field "doc_id": unlabelled needs a pattern (the id is picked from the start of the first cell with it); it is not read without one');
      unlabelled = void 0;
    }
    fields.push({ name, type, labels: [...new Set(labels.map((l) => collapse(l)).filter(Boolean))], ...pattern ? { pattern, patternSource } : {}, ...pattern && mode === "prefer" ? { prefer: true } : {}, ...unlabelled ? { unlabelled } : {} });
  }
  const byName = new Map(fields.map((f) => [f.name, f]));
  const labelToField = /* @__PURE__ */ new Map();
  const labelNorms = [];
  for (const f of fields) for (const l of f.labels) {
    const n = normLabel(l);
    if (!n || labelToField.has(n)) continue;
    labelToField.set(n, f.name);
    labelNorms.push(n);
  }
  const sorted = [...labelNorms].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  let scan = null;
  let head = null;
  let bare = null;
  const labelRes = [];
  if (sorted.length) {
    scan = new RegExp("(?<![\\p{L}\\p{N}])(?:" + sorted.map(labelSource).join("|") + ")(?=\\s*[:\uFF1A])", "giu");
    head = new RegExp("^(?:" + sorted.map(labelSource).join("|") + ")(?=\\s+\\S)", "iu");
    bare = new RegExp("(?<![\\p{L}\\p{N}])(?:" + sorted.map(labelSource).join("|") + ")(?![\\p{L}\\p{N}])", "giu");
    for (const n of sorted) labelRes.push({ field: labelToField.get(n), re: new RegExp("^(?:" + labelSource(n) + ")$", "iu") });
  }
  const useDefaults = own?.defaultPlaceholders ?? top?.defaultPlaceholders ?? true;
  const userTexts = [.../* @__PURE__ */ new Set([...top?.placeholders ?? [], ...own?.placeholders ?? []])];
  const placeholders = useDefaults ? [...BUILTIN] : [];
  for (const p of userTexts) {
    const r = userRule(p, problems);
    if (r) placeholders.push(r);
  }
  const statusMap = /* @__PURE__ */ new Map();
  const classMap = /* @__PURE__ */ new Map();
  for (const [k, v] of Object.entries(DEFAULT_STATUS_MAP)) statusMap.set(keyOf(k), v);
  for (const src of [top?.statusMap, own?.statusMap]) for (const [k, v] of Object.entries(src ?? {})) statusMap.set(keyOf(k), v);
  for (const [k, v] of Object.entries(DEFAULT_CLASS_MAP)) classMap.set(keyOf(k), v);
  for (const src of [top?.classMap, own?.classMap]) for (const [k, v] of Object.entries(src ?? {})) classMap.set(keyOf(k), v);
  const idF = byName.get("doc_id");
  const titleF = byName.get("title");
  const uid = idF?.unlabelled ? idF : void 0;
  const utitle = titleF?.unlabelled ? titleF : void 0;
  const unlabelledFields = uid || utitle ? { ...uid ? { id: uid } : {}, ...utitle ? { title: utitle } : {} } : null;
  const sig = createHash("sha256").update(JSON.stringify({ v: READER_VERSION, i: INTERPRET_VERSION, sources, dateOrder, fields: fields.map((f) => [f.name, f.type, f.labels, f.patternSource ?? null, ...f.prefer || f.unlabelled ? [{ ...f.prefer ? { prefer: 1 } : {}, ...f.unlabelled ? { unlabelled: f.unlabelled } : {} }] : []]), ph: [useDefaults, userTexts], s: [...statusMap], c: [...classMap] })).digest("hex").slice(0, 24);
  return { rm: { sources, dateOrder, fields, byName, labelToField, scan, head, bare, labelRes, unlabelled: unlabelledFields, placeholders, statusMap, classMap, sig, problems }, dateEligible };
}
function mergeMetadataBlocks(base, over) {
  if (!base) return over;
  if (!over) return base;
  const fields = base.fields || over.fields ? { ...base.fields, ...over.fields } : void 0;
  const placeholders = base.placeholders || over.placeholders ? [.../* @__PURE__ */ new Set([...base.placeholders ?? [], ...over.placeholders ?? []])] : void 0;
  const statusMap = base.statusMap || over.statusMap ? { ...base.statusMap, ...over.statusMap } : void 0;
  const classMap = base.classMap || over.classMap ? { ...base.classMap, ...over.classMap } : void 0;
  const problems = [...base._problems ?? [], ...over._problems ?? []];
  const out = {
    ...over.sources ?? base.sources ? { sources: over.sources ?? base.sources } : {},
    ...fields ? { fields } : {},
    ...placeholders ? { placeholders } : {},
    ...(over.defaultPlaceholders ?? base.defaultPlaceholders) !== void 0 ? { defaultPlaceholders: over.defaultPlaceholders ?? base.defaultPlaceholders } : {},
    ...statusMap ? { statusMap } : {},
    ...classMap ? { classMap } : {},
    ...over.dateOrder ?? base.dateOrder ? { dateOrder: over.dateOrder ?? base.dateOrder } : {},
    ...problems.length ? { _problems: problems } : {}
  };
  return out;
}
var defaults;
function defaultMetadata() {
  return defaults ??= resolveBlocks(void 0, void 0);
}
var metaFieldNames = (rm) => rm.fields.map((f) => f.name);

// src/scan.ts
import fs from "node:fs";
import path from "node:path";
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
    const rel = path.relative(layer.base, abs).split(path.sep).join("/");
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
    const st = fs.lstatSync(file);
    return st.isFile() && st.size < 1e6 ? fs.readFileSync(file, "utf8") : null;
  } catch {
    return null;
  }
}
function gitTopOf(dir) {
  let d = dir;
  for (let i = 0; i < 64; i++) {
    try {
      fs.lstatSync(path.join(d, ".git"));
      return d;
    } catch {
    }
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
  return null;
}
function initialIgnoreLayers(root) {
  const top = gitTopOf(root);
  if (!top) return { layers: [], gitTop: null };
  const layers = [];
  const exclude = readText(path.join(top, ".git", "info", "exclude"));
  if (exclude) layers.push({ base: top, rules: compileGitignore(exclude) });
  const chain = [];
  for (let d = root; ; d = path.dirname(d)) {
    chain.unshift(d);
    if (d === top || path.dirname(d) === d) break;
  }
  for (const d of chain) {
    const t = readText(path.join(d, ".gitignore"));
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
    if (fs.lstatSync(root).isSymbolicLink()) {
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
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      skipped.unreadable++;
      return;
    }
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    let here = layers;
    if (gitTop && dir !== root) {
      const t = readText(path.join(dir, ".gitignore"));
      if (t) here = [...layers, { base: dir, rules: compileGitignore(t) }];
    }
    for (const e of entries) {
      if (overCap) return;
      if (enforce && ++visited > MAX_WALK_ENTRIES) {
        overCap = `more than ${MAX_WALK_ENTRIES.toLocaleString("en-US")} directory entries`;
        return;
      }
      const abs = path.join(dir, e.name);
      const rel = path.relative(root, abs).split(path.sep).join("/");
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
      if (!exts.has(path.extname(e.name).toLowerCase())) {
        if (!e.name.startsWith(".")) {
          const x = path.extname(e.name).toLowerCase() || "(none)";
          otherTypes[x] = (otherTypes[x] ?? 0) + 1;
        }
        continue;
      }
      let st;
      try {
        st = fs.lstatSync(abs);
      } catch {
        skipped.unreadable++;
        continue;
      }
      const ext = path.extname(e.name).toLowerCase();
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

// src/metaRead.ts
var collapse2 = (s) => s.replace(/\s+/g, " ").trim();
var MONTHS = /* @__PURE__ */ new Map([["jan", 1], ["january", 1], ["feb", 2], ["february", 2], ["mar", 3], ["march", 3], ["apr", 4], ["april", 4], ["may", 5], ["jun", 6], ["june", 6], ["jul", 7], ["july", 7], ["aug", 8], ["august", 8], ["sep", 9], ["sept", 9], ["september", 9], ["oct", 10], ["october", 10], ["nov", 11], ["november", 11], ["dec", 12], ["december", 12]]);
var pad = (n) => String(n).padStart(2, "0");
var daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function ymd(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || y < 1900 || y > 2199 || m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
var year2 = (yy) => yy <= 69 ? 2e3 + yy : 1900 + yy;
function findDate(text, order = "mdy") {
  const s = text.normalize("NFKC");
  const found = [];
  const add = (m, iso, rank) => {
    if (iso) found.push({ iso, at: m.index ?? 0, len: m[0].length, rank });
  };
  for (const m of s.matchAll(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) add(m, ymd(+m[1], +m[2], +m[3]), 0);
  for (const m of s.matchAll(/(?<!\d)(\d{4})(\d{2})(\d{2})(?!\d)/g)) add(m, ymd(+m[1], +m[2], +m[3]), 1);
  for (const m of s.matchAll(/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/g)) {
    const a = +m[1];
    const b = +m[2];
    const cs = m[3];
    const c = cs.length === 2 ? year2(+cs) : +cs;
    let iso;
    if (order === "ymd" && cs.length === 2) iso = ymd(year2(a), b, +cs);
    else if (order === "dmy") iso = ymd(c, b, a) ?? ymd(c, a, b);
    else iso = ymd(c, a, b) ?? ymd(c, b, a);
    add(m, iso, 2);
  }
  for (const m of s.matchAll(/(?<![A-Za-z])(\d{1,2})(?:st|nd|rd|th)?[\s\-./]*(?:of\s+)?([A-Za-z]{3,9})\.?,?[\s\-./]*(\d{4}|\d{2})(?!\d)/gi)) {
    const mo = MONTHS.get(m[2].toLowerCase());
    if (mo) add(m, ymd(m[3].length === 2 ? year2(+m[3]) : +m[3], mo, +m[1]), 3);
  }
  for (const m of s.matchAll(/(?<![A-Za-z])([A-Za-z]{3,9})\.?\s*(\d{1,2})(?:st|nd|rd|th)?,?[\s\-./]+(\d{4})(?!\d)/gi)) {
    const mo = MONTHS.get(m[1].toLowerCase());
    if (mo) add(m, ymd(+m[3], mo, +m[2]), 4);
  }
  found.sort((x, y) => x.at - y.at || x.rank - y.rank);
  const f = found[0];
  return f ? { iso: f.iso, at: f.at, len: f.len } : null;
}
function normalizeDate(raw, order = "mdy") {
  return findDate(raw, order)?.iso ?? null;
}
var REV_TOKEN = "([A-Za-z]{1,2}|[A-Za-z]\\d{1,3}|\\d+(?:\\.\\d+){0,2}[A-Za-z]?)";
var REV = new RegExp(`^\\s*(?:(?:revision|rev)\\b\\.?\\s*(?:level|letter|no\\.?|number|#)?\\s*[:#.\\-]?\\s*)?${REV_TOKEN}(?=$|[\\s(,;\\-\u2013\u2014/])`, "i");
function normalizeRevision(raw) {
  const m = REV.exec(raw.normalize("NFKC"));
  return m ? m[1].toUpperCase() : null;
}
var MAX_VALUE = 200;
var MAX_TITLE = 300;
function isPlaceholder(value, type, rm = defaultMetadata()) {
  const v = collapse2(value);
  return rm.placeholders.some((p) => p.test(v, type));
}
function acceptValue(field, text, rm) {
  const raw = collapse2(text).replace(/^[\s|;,]+|[\s|;,]+$/g, "");
  if (!raw) return null;
  if (isPlaceholder(raw, field.type, rm)) return { kind: "placeholder" };
  let v = raw;
  let miss = false;
  if (field.pattern) {
    const m = field.pattern.exec(v);
    if (m) {
      v = collapse2(m[1] ?? m[0]);
      if (!v) return { kind: "rejected", raw };
      if (isPlaceholder(v, field.type, rm)) return { kind: "placeholder" };
    } else if (field.prefer) miss = true;
    else return { kind: "rejected", raw };
  }
  const flag = miss ? { miss: true } : {};
  if (field.type === "date") {
    const iso = normalizeDate(v, rm.dateOrder);
    return iso ? { kind: "ok", value: iso, raw, ...flag } : { kind: "rejected", raw };
  }
  if (field.type === "revision") {
    const r = normalizeRevision(v);
    return r ? { kind: "ok", value: r, raw, ...flag } : { kind: "rejected", raw };
  }
  if (v.length > (field.name === "title" ? MAX_TITLE : MAX_VALUE)) return { kind: "rejected", raw };
  const mapped = field.name === "status" ? rm.statusMap.get(keyOf(v)) : field.name === "class" ? rm.classMap.get(keyOf(v)) : void 0;
  return { kind: "ok", value: mapped ?? v, raw, ...flag };
}
function comparable(field, value, rm) {
  const t = collapse2(value);
  if (!t) return null;
  if (field.type === "date") return normalizeDate(t, rm.dateOrder);
  if (field.type === "revision") return normalizeRevision(t);
  const mapped = field.name === "status" ? rm.statusMap.get(keyOf(t)) : field.name === "class" ? rm.classMap.get(keyOf(t)) : void 0;
  return keyOf(mapped ?? t);
}
function textToBlocks(text) {
  const out = [];
  let table = null;
  const close = () => {
    if (table?.length) out.push(table);
    table = null;
  };
  for (const line of text.split(/\r?\n/)) {
    if (line.includes("|")) {
      if (/^[\s|:\-]+$/.test(line)) continue;
      const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      (table ??= []).push(cells);
      continue;
    }
    close();
    const t = line.trim();
    if (t) out.push(t);
  }
  close();
  return out;
}
var HISTORY_WORDS = /* @__PURE__ */ new Set(["description", "change", "changes", "change description", "description of change", "description of changes", "reason for change", "details", "summary", "history"]);
var MAX_LABEL_CELL = 60;
var MAX_LOOSE_LINE = 160;
function fieldOfLabel(text, rm) {
  const t = text.trim();
  if (!t || t.length > MAX_LABEL_CELL) return null;
  const n = normLabel(t);
  if (!n) return null;
  return rm.labelToField.get(n) ?? rm.labelRes.find((x) => x.re.test(t))?.field ?? null;
}
function colonPairs(line, rm) {
  if (!rm.scan) return [];
  const re = new RegExp(rm.scan.source, rm.scan.flags);
  const hits = [];
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const field = fieldOfLabel(m[0], rm);
    if (!field) {
      if (m[0] === "") re.lastIndex++;
      continue;
    }
    const after = /^\s*[:：]\s*/.exec(line.slice(m.index + m[0].length));
    hits.push({ field, start: m.index, end: m.index + m[0].length + (after ? after[0].length : 0) });
  }
  return hits.map((h, i) => ({ field: h.field, text: collapse2(line.slice(h.end, hits[i + 1]?.start ?? line.length)) }));
}
function loosePairs(line, rm) {
  if (!rm.head || line.length > MAX_LOOSE_LINE) return [];
  const out = [];
  let rest = line.trim();
  for (let guard = 0; guard < 12 && rest; guard++) {
    const m = rm.head.exec(rest);
    if (!m) break;
    const field = fieldOfLabel(m[0], rm);
    const f = field ? rm.byName.get(field) : void 0;
    if (!f) break;
    const after = rest.slice(m[0].length).trimStart();
    let len = 0;
    let text = "";
    if (f.type === "date") {
      const d = findDate(after, rm.dateOrder);
      if (!d || d.at > 1) break;
      len = d.at + d.len;
      text = after.slice(0, len);
    } else if (f.type === "revision") {
      const t = /^\S+/.exec(after);
      if (!t || !/^(?:[A-Za-z]{1,2}|[A-Za-z]\d{1,3}|\d+(?:\.\d+){0,2}[A-Za-z]?)[,;]?$/.test(t[0])) break;
      len = t[0].length;
      text = t[0];
    } else if (f.pattern) {
      const p = f.pattern.exec(after);
      if (!p || p.index > 1) break;
      len = p.index + p[0].length;
      text = p[0];
    } else break;
    out.push({ field: f.name, text });
    rest = after.slice(len).trimStart();
  }
  return out;
}
function analyseCell(cell, rm) {
  const lines = cell.split(/\r?\n/).map(collapse2).filter(Boolean);
  if (!lines.length) return { k: "blank" };
  if (lines.length > 1) {
    const whole = fieldOfLabel(lines.join(" "), rm);
    if (whole && !colonPairs(lines.join(" "), rm).length) return { k: "label", field: whole, text: lines.join(" ") };
  }
  const pairs = [];
  let label = null;
  let labelText = "";
  let looseOnly = false;
  const texts = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cp = colonPairs(line, rm);
    if (cp.length) {
      for (let j = 0; j < cp.length; j++) {
        const p = cp[j];
        if (!p.text && j === cp.length - 1) {
          const next = lines[i + 1];
          if (next !== void 0 && !colonPairs(next, rm).length && !fieldOfLabel(next, rm)) {
            pairs.push({ field: p.field, text: next });
            i++;
          } else {
            label = p.field;
            labelText = line;
          }
        } else pairs.push(p);
      }
      continue;
    }
    const bare = fieldOfLabel(line, rm);
    if (bare) {
      const next = lines[i + 1];
      if (next !== void 0 && !colonPairs(next, rm).length && !fieldOfLabel(next, rm)) {
        pairs.push({ field: bare, text: next });
        i++;
      } else if (lines.length === 1) {
        label = bare;
        labelText = line;
      } else pairs.push({ field: bare, text: "" });
      continue;
    }
    const loose = loosePairs(line, rm);
    if (loose.length) {
      pairs.push(...loose);
      looseOnly = true;
      continue;
    }
    texts.push(line);
  }
  if (pairs.length) {
    if (label) pairs.push({ field: label, text: "" });
    return { k: "pairs", pairs, cell: lines.join(" "), ...looseOnly && lines.length === 1 ? { loose: true } : {} };
  }
  if (label) return { k: "label", field: label, text: labelText };
  return { k: "text", text: texts.join(" ") };
}
function groupCandidates(rows, rm, out, seen) {
  const units = rows.map((r) => r.map((c) => analyseCell(c, rm)));
  const present = (r) => (r ?? []).filter((u) => u.k !== "blank");
  const isString = (field) => (rm.byName.get(field)?.type ?? "string") === "string";
  for (let ri = 0; ri < rows.length; ri++) {
    const row = units[ri];
    const cells = rows[ri];
    const next = units[ri + 1];
    if (!row.some((u) => u.k === "pairs" || u.k === "label")) continue;
    if (cells.some((c) => HISTORY_WORDS.has(normLabel(c)))) continue;
    const mine = present(row);
    const labelRow = mine.length >= 2 && mine.every((u) => u.k === "label") && present(next).some((u) => u.k === "text");
    const unresolved = [];
    for (let c = 0; c < row.length; c++) {
      const u = row[c];
      if (u.k === "pairs") {
        for (const p of u.pairs) {
          seen.labels++;
          if (p.text) out.push(p);
          else unresolved.push({ field: p.field, col: c });
        }
        continue;
      }
      if (u.k !== "label") continue;
      seen.labels++;
      let j = c + 1;
      while (j < row.length && row[j].k === "blank") j++;
      const v = row[j];
      if (v && v.k === "text") {
        out.push({ field: u.field, text: v.text });
        c = j;
      } else if (v && v.k === "pairs" && v.loose) {
        out.push({ field: u.field, text: v.cell });
        c = j;
      } else if (v && v.k === "label" && !labelRow && isString(u.field)) {
        let k = j + 1;
        while (k < row.length && row[k].k === "blank") k++;
        if (row[k]?.k !== "text") {
          out.push({ field: u.field, text: v.text });
          c = j;
        } else unresolved.push({ field: u.field, col: c });
      } else unresolved.push({ field: u.field, col: c });
    }
    if (unresolved.length >= 2 && next) {
      for (const u of unresolved) {
        const v = next[u.col];
        if (v && v.k === "text") out.push({ field: u.field, text: v.text });
      }
    } else if (unresolved.length === 1 && mine.length === 1 && present(next).length === 1) {
      const v = present(next)[0];
      const after = present(units[ri + 2]);
      if (v.k === "text") out.push({ field: unresolved[0].field, text: v.text });
      else if (v.k === "label" && isString(unresolved[0].field) && after[0]?.k !== "text") out.push({ field: unresolved[0].field, text: v.text });
    }
  }
}
function finish(cands, labels, rm) {
  const by = /* @__PURE__ */ new Map();
  for (const c of cands) (by.get(c.field) ?? by.set(c.field, []).get(c.field)).push(c.text);
  const fields = /* @__PURE__ */ new Map();
  const placeholders = [];
  const rejected = /* @__PURE__ */ new Map();
  for (const f of rm.fields) {
    const texts = by.get(f.name);
    if (!texts) continue;
    let ph = false;
    let rej;
    for (const t of texts) {
      const a = acceptValue(f, t, rm);
      if (!a) continue;
      if (a.kind === "ok") {
        fields.set(f.name, { value: a.value, raw: a.raw, ...a.miss ? { miss: true } : {} });
        ph = false;
        rej = void 0;
        break;
      }
      if (a.kind === "placeholder") ph = true;
      else rej ??= a.raw;
    }
    if (!fields.has(f.name)) {
      if (ph) placeholders.push(f.name);
      else if (rej) rejected.set(f.name, rej);
    }
  }
  return { fields, placeholders, rejected, found: labels > 0 };
}
var REV_SHAPE = /^(?:[A-Za-z]{1,2}|[A-Za-z]\d{1,3}|\d+(?:\.\d+){0,2}[A-Za-z]?)[,;]?$/;
function labelBoundary(text, rm) {
  if (!rm.bare) return -1;
  const re = new RegExp(rm.bare.source, rm.bare.flags);
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === "") {
      re.lastIndex++;
      continue;
    }
    const field = fieldOfLabel(m[0], rm);
    const f = field ? rm.byName.get(field) : void 0;
    if (!f) continue;
    const after = text.slice(m.index + m[0].length);
    const t = after.trimStart();
    if (/^[:：]/.test(t)) return m.index;
    if (f.type === "string") {
      if (f.pattern) {
        const p = f.pattern.exec(t);
        if (p && p.index <= 1) return m.index;
      }
      continue;
    }
    if (!t) return m.index;
    if (f.type === "date") {
      const d = findDate(t, rm.dateOrder);
      if (d && d.at <= 1) return m.index;
    } else {
      const x = /^\S+/.exec(t);
      if (x && REV_SHAPE.test(x[0])) return m.index;
    }
  }
  return -1;
}
function firstCell(blocks) {
  for (const b of blocks) {
    if (typeof b === "string") {
      if (b.trim()) return { cell: b };
      continue;
    }
    for (const row of b) for (let i = 0; i < row.length; i++) if (row[i].trim()) {
      const n = row.slice(i + 1).find((c) => c.trim());
      return { cell: row[i], ...n !== void 0 ? { next: n } : {} };
    }
  }
  return null;
}
var unglueCache = /* @__PURE__ */ new WeakMap();
function glueRe(rm) {
  if (unglueCache.has(rm)) return unglueCache.get(rm);
  const ci = (c) => /[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const labels = [...rm.labelToField.keys()].filter((l) => l.length >= 3 && /^[a-z]/.test(l)).sort((a, b) => b.length - a.length);
  const alt = labels.map((l) => {
    const w = l.split(" ").map((x, i) => i === 0 ? x[0].toUpperCase() + [...x.slice(1)].map(ci).join("") : [...x].map(ci).join(""));
    return w.join("\\s+");
  });
  const re = alt.length ? new RegExp(`(?<=[a-z0-9)\\]])(${alt.join("|")})(?=\\s*[:\uFF1A]|\\.?\\s+\\d|\\.?\\s+[A-Z]\\.?(?:\\s|$))`, "g") : null;
  unglueCache.set(rm, re);
  return re;
}
function unglue(text, rm) {
  const re = glueRe(rm);
  return re ? text.replace(re, " $1") : text;
}
var ungluedBlocks = (blocks, rm) => blocks.map((b) => typeof b === "string" ? unglue(b, rm) : b.map((row) => row.map((c) => unglue(c, rm))));
function isStructuredId(id) {
  const L = /[A-Za-z]/.test(id), D = /\d/.test(id);
  if (!L || !D || /^\d+[xX×]\d+$/.test(id)) return false;
  return /-/.test(id) ? id.replace(/-/g, "").length >= 3 : id.length >= 5;
}
function findIdIn(f, text, structured = false) {
  const re = new RegExp("(?<![A-Za-z0-9-])(?:" + f.pattern.source + ")(?=$|[\\s:|,;)])", f.pattern.flags.replace(/[gy]/g, "") + "g");
  const whole = text.trim();
  for (const m of text.matchAll(re)) {
    const hit = m[0].trim();
    const at = m.index ?? 0;
    const id = collapse2(m[1] ?? m[0]);
    if (!id) continue;
    if (structured) {
      if (isStructuredId(id)) return id;
      continue;
    }
    if (/[A-Za-z]/.test(hit)) return id;
    if (hit === whole) return id;
    const before = at === 0 ? "" : text[at - 1];
    const after = text[at + m[0].length] ?? "";
    if ((before === "" || /[\s(|,;]/.test(before)) && (after === "" || /[\s)|,;]/.test(after)) && !/[:/.]/.test(m[0])) return id;
  }
  return void 0;
}
function applyUnlabelled(blocks, rm, r, anywhere, pdfPage1 = false) {
  const u = rm.unlabelled;
  if (!u) return;
  const first = firstCell(blocks);
  if (!first) return;
  const cell = first.cell;
  const lines = cell.split(/\r?\n/).map(collapse2).filter(Boolean);
  const line = lines[0];
  if (!line) return;
  const raw = line.length > 200 ? line.slice(0, 200) : line;
  const idField = rm.byName.get("doc_id");
  let idText;
  let rest = line;
  let mid;
  let elsewhere;
  let pdfTitle;
  if (idField?.pattern) {
    const m = new RegExp("^\\s*(?:" + idField.pattern.source + ")", idField.pattern.flags.replace(/[gy]/g, "")).exec(line);
    if (m && /^(?:$|[\s:|])/.test(line.slice(m[0].length))) {
      idText = collapse2(m[1] ?? m[0]);
      rest = line.slice(m[0].length);
    } else if (u.id) {
      const any = anywhere ? findIdIn(idField, collapse2(cell.replace(/\r?\n/g, " "))) : void 0;
      if (any) mid = any;
      else if (pdfPage1 && !r.fields.has(idField.name) && !r.placeholders.includes(idField.name)) {
        const rows = (blocks.find((b) => typeof b !== "string") ?? []).filter((row) => row.some((c) => c.trim())).slice(0, 8);
        let at = -1;
        scan2: for (let i = 0; i < rows.length; i++) for (const c of rows[i]) {
          const x = findIdIn(idField, collapse2(c.replace(/\r?\n/g, " ")), true);
          if (x) {
            elsewhere = x;
            at = i;
            break scan2;
          }
        }
        if (at >= 0) {
          const text = (row) => {
            for (const c of row) {
              const t = collapse2(c.replace(/\r?\n/g, " "));
              if (t && !t.includes(elsewhere) && !/^(?:pg|page)\b/i.test(t) && !/\b\d+\s+of\s+\d+\b/i.test(t) && labelBoundary(t, rm) < 0 && !colonPairs(t, rm).length && !/[:：]\s*\S/.test(t) && analyseCell(t, rm).k === "text" && new RegExp("\\p{L}{2}", "u").test(t)) return t;
            }
            return void 0;
          };
          for (let d = 1; d <= at && pdfTitle === void 0; d++) pdfTitle = text(rows[at - d]);
          for (let d = 1; at + d < rows.length && pdfTitle === void 0; d++) pdfTitle = text(rows[at + d]);
        }
      } else {
        const table = blocks.find((b) => typeof b !== "string");
        scan: for (const row of anywhere ? table ?? [] : []) for (const c of row) {
          const x = findIdIn(idField, collapse2(c.replace(/\r?\n/g, " ")));
          if (x) {
            elsewhere = x;
            break scan;
          }
        }
      }
    }
  }
  const set = (f, text) => {
    if (text === void 0 || r.fields.has(f.name)) return;
    const a = acceptValue({ ...f, pattern: void 0 }, text, rm);
    if (!a) return;
    if (a.kind === "ok") {
      r.fields.set(f.name, { value: a.value, raw });
      r.rejected.delete(f.name);
      const i = r.placeholders.indexOf(f.name);
      if (i >= 0) r.placeholders.splice(i, 1);
      r.found = true;
    } else if (a.kind === "placeholder" && !r.placeholders.includes(f.name)) {
      r.placeholders.push(f.name);
      r.found = true;
    }
  };
  if (u.id) set(u.id, mid ?? elsewhere ?? idText);
  if (u.title) {
    if (mid !== void 0) return;
    if (pdfTitle !== void 0) {
      set(u.title, pdfTitle);
      return;
    }
    if (u.id && idText === void 0) {
      if (elsewhere === void 0) return;
      if (analyseCell(cell, rm).k === "text") {
        const t2 = lines[0];
        const b2 = labelBoundary(t2, rm);
        set(u.title, (b2 >= 0 ? t2.slice(0, b2) : t2).replace(/[\s:|\-–—,;]+$/, ""));
      }
      return;
    }
    let t = rest.replace(/^[\s:|\-–—]+/, "");
    if (!t && lines[1] && labelBoundary(lines[1], rm) !== 0) t = lines[1];
    if (!t && first.next) {
      const nl = collapse2(first.next.split(/\r?\n/).find((x) => x.trim()) ?? "");
      const b0 = nl ? labelBoundary(nl, rm) : 0;
      const nx = analyseCell(first.next, rm);
      if (nl && (b0 > 0 || b0 < 0 && nx.k === "text")) t = nl;
    }
    const b = labelBoundary(t, rm);
    if (b >= 0) t = t.slice(0, b);
    set(u.title, t.replace(/[\s:|\-–—,;]+$/, ""));
  }
}
var IMPLICIT_REV = /(?<![A-Za-z0-9])(?:Rev|REV|rev)\.?\s+([A-Za-z]|\d{1,3}(?:\.\d{1,2})?)(?=$|[\s,;|)])/;
function applyImplicitRevision(blocks, rm, r) {
  const f = rm.byName.get("revision");
  if (!f || r.fields.has("revision") || r.placeholders.includes("revision") || r.rejected.has("revision")) return;
  const texts = blocks.flatMap((b) => typeof b === "string" ? [b] : b.flatMap((row) => row));
  for (const t of texts) for (const line of t.split(/\r?\n/)) {
    if (colonPairs(line, rm).length) continue;
    const m = IMPLICIT_REV.exec(line);
    if (!m) continue;
    const a = acceptValue(f, m[1], rm);
    if (!a || a.kind !== "ok") continue;
    r.fields.set("revision", { value: a.value, raw: collapse2(m[0]) });
    r.found = true;
    return;
  }
}
function readBlocks(blocks0, rm = defaultMetadata(), o = {}) {
  const blocks = ungluedBlocks(blocks0, rm);
  const cands = [];
  const seen = { labels: 0 };
  let lines = [];
  const flush = () => {
    if (lines.length) groupCandidates(lines, rm, cands, seen);
    lines = [];
  };
  for (const b of blocks) {
    if (typeof b === "string") {
      lines.push([b]);
      continue;
    }
    flush();
    groupCandidates(b, rm, cands, seen);
  }
  flush();
  const r = finish(cands, seen.labels, rm);
  applyUnlabelled(blocks, rm, r, o.anywhere === true, o.pdfPage1 === true);
  if (o.implicitRevision) applyImplicitRevision(blocks, rm, r);
  return r;
}
var sawEffective = (r) => r.fields.has("effective_date") || r.placeholders.includes("effective_date") || r.rejected.has("effective_date");
function addDateFallback(rm, reads, again) {
  const fb = rm.dateFallback;
  if (!fb || reads.some(sawEffective)) return;
  for (let i = 0; i < reads.length; i++) {
    const r2 = again(fb, i);
    const v = r2.fields.get("effective_date");
    const base = reads[i];
    if (v) base.fields.set("effective_date", v);
    else if (r2.placeholders.includes("effective_date")) base.placeholders.push("effective_date");
    else if (r2.rejected.has("effective_date")) base.rejected.set("effective_date", r2.rejected.get("effective_date"));
    else continue;
    base.found = true;
    return;
  }
}
function readHeaderBlock(input, rm = defaultMetadata()) {
  const blocks = typeof input === "string" ? textToBlocks(input) : input;
  const r = readBlocks(blocks, rm, { implicitRevision: true, anywhere: true });
  addDateFallback(rm, [r], (rm2) => readBlocks(blocks, rm2));
  const fields = {};
  const raw = {};
  const miss = [];
  for (const f of rm.fields) {
    const v = r.fields.get(f.name);
    if (v) {
      fields[f.name] = v.value;
      if (v.raw !== v.value) raw[f.name] = v.raw;
      if (v.miss) miss.push(f.name);
    } else {
      const x = r.rejected.get(f.name);
      if (x) raw[f.name] = x;
    }
  }
  return { fields, raw, placeholders: [...r.placeholders], found: r.found, ...miss.length ? { patternMiss: miss } : {} };
}
function readSidecar(obj, rm) {
  const fields = /* @__PURE__ */ new Map();
  const placeholders = [];
  const rejected = /* @__PURE__ */ new Map();
  let found = false;
  const byLower = new Map(rm.fields.map((f) => [f.name.toLowerCase(), f]));
  for (const f of rm.fields) {
    const key = Object.keys(obj).find((k) => byLower.get(k.toLowerCase()) === f);
    if (key === void 0) continue;
    const v = obj[key];
    if (typeof v !== "string" && typeof v !== "number") continue;
    found = true;
    const a = acceptValue(f, String(v), rm);
    if (!a) continue;
    if (a.kind === "ok") fields.set(f.name, { value: a.value, raw: a.raw, ...a.miss ? { miss: true } : {} });
    else if (a.kind === "placeholder") placeholders.push(f.name);
    else rejected.set(f.name, a.raw);
  }
  return { fields, placeholders, rejected, found };
}
var TEMPLATE_REVISIONS = /* @__PURE__ */ new Set(["0", "00", "1", "01", "A"]);
function interpretSources(rm, parts) {
  const reads = /* @__PURE__ */ new Map();
  for (const s of rm.sources) {
    if (s === "sidecar") {
      if (parts.sidecar) reads.set(s, readSidecar(parts.sidecar, rm));
    } else {
      const b = parts[s];
      if (b && b.length) reads.set(s, readBlocks(b, rm, s === "header" ? { implicitRevision: true, anywhere: true } : parts.page1Pdf ? { pdfPage1: true } : {}));
    }
  }
  if (rm.dateFallback) {
    const keys = [...reads.keys()];
    addDateFallback(rm, [...reads.values()], (rm2, i) => {
      const k = keys[i];
      return k === "sidecar" ? { fields: /* @__PURE__ */ new Map(), placeholders: [], rejected: /* @__PURE__ */ new Map(), found: false } : readBlocks(parts[k], rm2);
    });
  }
  const meta = {};
  const provenance = {};
  const raw = {};
  const placeholders = [];
  const patternMiss = [];
  let found = false;
  for (const r of reads.values()) found ||= r.found;
  for (const f of rm.fields) {
    let done = false;
    for (const s of rm.sources) {
      const v = reads.get(s)?.fields.get(f.name);
      if (v) {
        meta[f.name] = v.value;
        provenance[f.name] = s;
        if (v.raw !== v.value) raw[f.name] = v.raw;
        if (v.miss) patternMiss.push(f.name);
        done = true;
        break;
      }
    }
    if (done) continue;
    if ([...reads.values()].some((r) => r.placeholders.includes(f.name))) {
      placeholders.push(f.name);
      continue;
    }
    for (const r of reads.values()) {
      const x = r.rejected.get(f.name);
      if (x) {
        raw[f.name] = x;
        break;
      }
    }
  }
  const dateFields = rm.fields.filter((f) => f.type === "date").map((f) => f.name);
  const blank = placeholders.length > 0 && meta["doc_id"] === void 0 && dateFields.every((n) => meta[n] === void 0);
  const defaultRevision = typeof meta["revision"] === "string" && TEMPLATE_REVISIONS.has(meta["revision"]) && placeholders.includes("doc_id");
  return { meta: { ...meta, provenance, placeholders, ...Object.keys(raw).length ? { raw } : {}, ...patternMiss.length ? { patternMiss } : {}, ...blank ? { blank_template: true } : {}, ...defaultRevision ? { revisionIsDefault: true } : {} }, found: found || Object.keys(provenance).length > 0 };
}
var metaFound = (m) => Object.keys(m.provenance).length > 0 || m.placeholders.length > 0 || m.raw !== void 0 && Object.keys(m.raw).length > 0;

export {
  READER_VERSION,
  DEFAULT_SOURCES,
  DEFAULT_FIELDS,
  DEFAULT_FIELD_NAMES,
  DEFAULT_STATUS_MAP,
  DEFAULT_CLASS_MAP,
  normLabel,
  cleanMetadataBlock,
  resolveMetadata,
  resolveBlocks,
  mergeMetadataBlocks,
  defaultMetadata,
  metaFieldNames,
  MAX_FILE_BYTES,
  MAX_CANDIDATE_FILES,
  MAX_CANDIDATE_BYTES,
  DEFAULT_EXCLUDES,
  LEGACY_SETUP_EXTENSIONS,
  SETUP_DEFAULT_EXTENSIONS,
  isSecretLike,
  compileGitignore,
  scanDirectory,
  findDate,
  normalizeDate,
  normalizeRevision,
  isPlaceholder,
  acceptValue,
  comparable,
  textToBlocks,
  readBlocks,
  readHeaderBlock,
  readSidecar,
  interpretSources,
  metaFound
};
//# sourceMappingURL=chunk-GWO4SI2K.js.map
