// src/embed/localBackend.ts
var LocalEmbedError = class extends Error {
  constructor(kind, message, fix) {
    super(message);
    this.kind = kind;
    this.fix = fix;
    this.name = "LocalEmbedError";
  }
};

// src/embed/localFiles.ts
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
var DEFAULT_MODEL_FILE = "model_optimized.onnx";
var TOKENIZER_FILE = "tokenizer.json";
var RUNTIME_PACKAGE = "onnxruntime-node";
var RUNTIME_RANGE = "~1.31.0";
var runtimeInstallLine = (runtimeDir) => `ONNXRUNTIME_NODE_INSTALL=skip npm install ${runtimeDir ? `--prefix ${/\s/.test(runtimeDir) ? `"${runtimeDir}"` : runtimeDir} ` : ""}${RUNTIME_PACKAGE}@${RUNTIME_RANGE}`;
var fact = (p) => {
  try {
    const st = fs.statSync(p);
    return st.isFile() ? { path: p, exists: true, bytes: st.size } : { path: p, exists: false };
  } catch {
    return { path: p, exists: false };
  }
};
function modelFacts(modelDir, modelFile) {
  let dirExists = false;
  try {
    dirExists = fs.statSync(modelDir).isDirectory();
  } catch {
  }
  return { modelDir, dirExists, model: fact(path.join(modelDir, modelFile)), tokenizer: fact(path.join(modelDir, TOKENIZER_FILE)) };
}
function modelProblem(f) {
  const modelFile = path.basename(f.model.path);
  if (!f.dirExists) return new LocalEmbedError("model-dir", `the model folder ${f.modelDir} does not exist`, `create ${f.modelDir} and copy ${modelFile} and ${TOKENIZER_FILE} into it`);
  const missing = [...f.model.exists ? [] : [modelFile], ...f.tokenizer.exists ? [] : [TOKENIZER_FILE]];
  if (!missing.length) return null;
  return new LocalEmbedError(f.model.exists ? "tokenizer" : "model-file", `${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} missing from the model folder ${f.modelDir}`, `copy ${missing.join(" and ")} into ${f.modelDir}`);
}
var memo = /* @__PURE__ */ new Map();
async function sha256File(file) {
  const st = fs.statSync(file);
  const key = `${file}|${st.size}|${st.mtimeMs}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const h = crypto.createHash("sha256");
  await new Promise((resolve, reject) => {
    const s = fs.createReadStream(file);
    s.on("data", (c) => h.update(c));
    s.on("error", reject);
    s.on("end", () => resolve());
  });
  const hex = h.digest("hex");
  memo.set(key, hex);
  return hex;
}
function readPackage(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    if (j.name !== RUNTIME_PACKAGE || typeof j.version !== "string") return null;
    const entry = path.join(dir, j.main ?? "dist/index.js");
    return fs.statSync(entry).isFile() ? { entry, version: j.version } : null;
  } catch {
    return null;
  }
}
function ancestors(start) {
  const out = [];
  let d = path.resolve(start);
  for (; ; ) {
    out.push(path.join(d, "node_modules", RUNTIME_PACKAGE));
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return out;
}
var fromPath = (u) => {
  try {
    return u.startsWith("file:") ? fileURLToPath(u) : u;
  } catch {
    return u;
  }
};
function locateRuntime(o) {
  const looked = [];
  const tries = [];
  if (o.runtimeDir) tries.push({ via: "runtimeDir", dirs: [path.join(o.runtimeDir, "node_modules", RUNTIME_PACKAGE), path.join(o.runtimeDir, RUNTIME_PACKAGE)], label: `runtimeDir ${o.runtimeDir}` });
  const installFrom = path.dirname(fromPath(o.runtimeFrom ?? import.meta.url));
  tries.push({ via: "install", dirs: ancestors(installFrom), label: `the librarian's own install (node_modules from ${installFrom} upward)` });
  tries.push({ via: "cwd", dirs: ancestors(o.cwd), label: `the current project (node_modules from ${o.cwd} upward)` });
  for (const t of tries) {
    looked.push(t.label);
    for (const d of t.dirs) {
      const p = readPackage(d);
      if (p) return { found: true, entry: p.entry, packageDir: d, version: p.version, via: t.via, looked };
    }
  }
  return { found: false, looked };
}
function runtimeMissing(loc, runtimeDir) {
  return new LocalEmbedError("runtime", `the ONNX runtime (${RUNTIME_PACKAGE}) was not found; looked in: ${loc.looked.join("; ")}`, `run ${runtimeInstallLine(runtimeDir)}${runtimeDir ? "" : " in the folder of your application, or set embedding.runtimeDir"}`);
}

// src/embed/vecmath.ts
function l2normalize(v) {
  const out = new Float32Array(v.length);
  let n = 0;
  for (let i = 0; i < v.length; i++) {
    out[i] = v[i];
    n += out[i] * out[i];
  }
  n = Math.sqrt(n);
  if (n > 0) for (let i = 0; i < out.length; i++) out[i] = out[i] / n;
  return out;
}

// src/embed/wordpiece.ts
import fs2 from "node:fs";
var RE_WS = new RegExp("\\p{White_Space}", "u");
var RE_PUNCT_UNI = new RegExp("\\p{P}", "u");
var RE_CTRL = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/u;
var isAsciiPunct = (c) => c >= 33 && c <= 47 || c >= 58 && c <= 64 || c >= 91 && c <= 96 || c >= 123 && c <= 126;
var isCJK = (c) => c >= 19968 && c <= 40959 || c >= 13312 && c <= 19903 || c >= 131072 && c <= 173791 || c >= 173824 && c <= 177983 || c >= 177984 && c <= 178207 || c >= 178208 && c <= 183983 || c >= 63744 && c <= 64255 || c >= 194560 && c <= 195103;
var TokenizerError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "TokenizerError";
  }
};
var MAX_QUESTION_TOKENS = 128;
var WordPiece = class _WordPiece {
  maxTokens;
  clsId;
  sepId;
  padId;
  unkId;
  vocabSize;
  cleanText;
  chinese;
  lower;
  strip;
  vocab;
  prefix;
  maxWordChars;
  added;
  addedRe;
  pairTemplate;
  constructor(json, o = {}) {
    const j = json;
    if (!j || typeof j !== "object") throw new TokenizerError("tokenizer.json is not a tokenizer description");
    if (j.model?.type !== "WordPiece") throw new TokenizerError(`tokenizer.json describes a ${j.model?.type ?? "unknown"} tokenizer; only WordPiece (BERT style) models are supported`);
    if (j.normalizer?.type !== "BertNormalizer") throw new TokenizerError(`tokenizer.json has a ${j.normalizer?.type ?? "missing"} normalizer; only BertNormalizer is supported`);
    if (j.pre_tokenizer?.type !== "BertPreTokenizer") throw new TokenizerError(`tokenizer.json has a ${j.pre_tokenizer?.type ?? "missing"} pre-tokenizer; only BertPreTokenizer is supported`);
    const n = j.normalizer;
    const m = j.model;
    if (!m.vocab || typeof m.vocab !== "object" || typeof m.unk_token !== "string") throw new TokenizerError("tokenizer.json has no vocabulary or no unknown token");
    this.cleanText = n.clean_text !== false;
    this.chinese = n.handle_chinese_chars !== false;
    this.lower = n.lowercase !== false;
    this.strip = n.strip_accents === null || n.strip_accents === void 0 ? this.lower : !!n.strip_accents;
    this.vocab = new Map(Object.entries(m.vocab));
    this.vocabSize = this.vocab.size;
    const unk = this.vocab.get(m.unk_token);
    if (unk === void 0) throw new TokenizerError("the unknown token of tokenizer.json is not in its vocabulary");
    this.unkId = unk;
    this.prefix = m.continuing_subword_prefix ?? "##";
    this.maxWordChars = m.max_input_chars_per_word ?? 100;
    const single = j.post_processor?.single ?? [];
    const specials = single.filter((s) => s.SpecialToken).map((s) => s.SpecialToken.id);
    const cls = specials[0];
    const sep = specials[specials.length - 1];
    const clsId = cls === void 0 ? void 0 : j.post_processor?.special_tokens?.[cls]?.ids[0];
    const sepId = sep === void 0 ? void 0 : j.post_processor?.special_tokens?.[sep]?.ids[0];
    if (clsId === void 0 || sepId === void 0 || specials.length < 2) throw new TokenizerError("tokenizer.json has no [CLS] ... [SEP] template");
    this.pairTemplate = _WordPiece.readPairTemplate(j);
    this.clsId = clsId;
    this.sepId = sepId;
    this.padId = this.vocab.get("[PAD]") ?? 0;
    this.added = new Map((j.added_tokens ?? []).filter((t) => !t.normalized).map((t) => [t.content, t.id]));
    this.addedRe = this.added.size ? new RegExp("(" + [...this.added.keys()].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")") : null;
    const max = o.maxTokens ?? 512;
    if (!Number.isInteger(max) || max < 3) throw new TokenizerError("maxTokens must be a whole number of at least 3");
    this.maxTokens = max;
  }
  /** The `pair` template of the file (`[CLS] A [SEP] B [SEP]` with the type id of each part), or null when the file has none or one this class does not know (a pair is then refused, never guessed). */
  static readPairTemplate(j) {
    const t = j.post_processor?.pair;
    if (!Array.isArray(t) || t.length < 3) return null;
    const out = [];
    let a = 0, b = 0;
    for (const e of t) {
      if (e.SpecialToken) {
        const id = j.post_processor?.special_tokens?.[e.SpecialToken.id]?.ids[0];
        if (id === void 0) return null;
        out.push({ kind: "special", id, type: e.SpecialToken.type_id ?? 0 });
      } else if (e.Sequence && (e.Sequence.id === "A" || e.Sequence.id === "B")) {
        if (e.Sequence.id === "A") a++;
        else b++;
        out.push({ kind: "seq", which: e.Sequence.id, type: e.Sequence.type_id ?? 0 });
      } else return null;
    }
    return a === 1 && b === 1 ? out : null;
  }
  /** Read and check a tokenizer.json file. */
  static fromFile(file, o = {}) {
    let json;
    try {
      json = JSON.parse(fs2.readFileSync(file, "utf8"));
    } catch {
      throw new TokenizerError("tokenizer.json is not readable JSON");
    }
    return new _WordPiece(json, o);
  }
  normalize(s) {
    let out = "";
    for (const ch of s) {
      const cp = ch.codePointAt(0);
      if (this.cleanText) {
        if (cp === 0 || cp === 65533) continue;
        const isSpaceControl = ch === "	" || ch === "\n" || ch === "\r";
        if (!isSpaceControl && RE_CTRL.test(ch)) continue;
        if (RE_WS.test(ch)) {
          out += " ";
          continue;
        }
      }
      out += this.chinese && isCJK(cp) ? ` ${ch} ` : ch;
    }
    if (this.strip) out = out.normalize("NFD").replace(new RegExp("\\p{Mn}", "gu"), "");
    if (this.lower) {
      let o2 = "";
      for (const ch of out) o2 += ch.toLowerCase();
      out = o2;
    }
    return out;
  }
  preTokenize(s) {
    const words = [];
    let cur = "";
    for (const ch of s) {
      if (RE_WS.test(ch)) {
        if (cur) {
          words.push(cur);
          cur = "";
        }
        continue;
      }
      const cp = ch.codePointAt(0);
      if (isAsciiPunct(cp) || RE_PUNCT_UNI.test(ch)) {
        if (cur) {
          words.push(cur);
          cur = "";
        }
        words.push(ch);
        continue;
      }
      cur += ch;
    }
    if (cur) words.push(cur);
    return words;
  }
  wordpiece(word) {
    const chars = Array.from(word);
    if (chars.length > this.maxWordChars) return [this.unkId];
    const ids = [];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length;
      let found;
      while (start < end) {
        let sub = chars.slice(start, end).join("");
        if (start > 0) sub = this.prefix + sub;
        const id = this.vocab.get(sub);
        if (id !== void 0) {
          found = id;
          break;
        }
        end--;
      }
      if (found === void 0) return [this.unkId];
      ids.push(found);
      start = end;
    }
    return ids;
  }
  /** The ids of one text: [CLS] ... [SEP], at most `maxTokens` of them (the closing [SEP] is kept when the text is cut). An empty text is [CLS] [SEP]. */
  encode(text) {
    return [this.clsId, ...this.body(text, this.maxTokens - 2), this.sepId];
  }
  /** The ids of the text without the special tokens around it, at most `keep` of them. */
  body(text, keep) {
    const body = [];
    const segs = this.addedRe ? String(text).split(this.addedRe) : [String(text)];
    for (const seg of segs) {
      const a = this.added.get(seg);
      if (a !== void 0) {
        body.push(a);
        continue;
      }
      for (const w of this.preTokenize(this.normalize(seg))) {
        for (const id of this.wordpiece(w)) body.push(id);
        if (body.length > keep) break;
      }
      if (body.length > keep) break;
    }
    if (body.length > keep) body.length = keep;
    return body;
  }
  /** True when the file has a pair template (a cross-encoder reads `[CLS] question [SEP] passage [SEP]`). */
  get hasPair() {
    return this.pairTemplate !== null;
  }
  /** One (question, passage) pair, at most `maxTokens` ids in all. THE QUESTION IS KEPT WHOLE (up to MAX_QUESTION_TOKENS, and never more than leaves one token for the passage); ONLY THE PASSAGE IS CUT to fit, and the closing special token stays. */
  encodePair(question, passage) {
    const tpl = this.pairTemplate;
    if (!tpl) throw new TokenizerError("tokenizer.json has no pair template ([CLS] A [SEP] B [SEP]), which a cross-encoder reads");
    const fixed = tpl.filter((p2) => p2.kind === "special").length;
    const room = Math.max(2, this.maxTokens - fixed);
    const q = this.body(question, Math.max(1, Math.min(MAX_QUESTION_TOKENS, room - 1)));
    const full = this.body(passage, room - q.length + 1);
    const p = full.length > room - q.length ? full.slice(0, room - q.length) : full;
    const ids = [];
    const typeIds = [];
    for (const part of tpl) {
      if (part.kind === "special") {
        ids.push(part.id);
        typeIds.push(part.type);
        continue;
      }
      for (const id of part.which === "A" ? q : p) {
        ids.push(id);
        typeIds.push(part.type);
      }
    }
    return { ids, typeIds, questionTokens: q.length, passageTokens: p.length, cut: full.length > p.length };
  }
  /** Pad already encoded texts into one batch for the model. `types` (one array per text, as `encodePair` gives them) fills the token type ids; without it they are all 0, as for a single text. */
  pad(encoded, types) {
    const length = Math.max(...encoded.map((e) => e.length));
    const batch = encoded.length;
    const ids = new BigInt64Array(batch * length);
    const mask = new BigInt64Array(batch * length);
    const typeIds = new BigInt64Array(batch * length);
    encoded.forEach((e, b) => {
      for (let i = 0; i < length; i++) {
        if (i < e.length) {
          ids[b * length + i] = BigInt(e[i]);
          mask[b * length + i] = 1n;
          if (types) typeIds[b * length + i] = BigInt(types[b][i] ?? 0);
        } else ids[b * length + i] = BigInt(this.padId);
      }
    });
    return { ids, mask, typeIds, batch, length, lengths: encoded.map((e) => e.length) };
  }
  /** Already encoded pairs padded into one batch (token type ids and all). */
  padPairs(pairs) {
    return this.pad(pairs.map((p) => p.ids), pairs.map((p) => p.typeIds));
  }
  /** A padded batch ready for the model. */
  batch(texts) {
    return this.pad(texts.map((t) => this.encode(t)));
  }
};

// src/embed/rerankEngine.ts
import path2 from "node:path";
import { pathToFileURL as pathToFileURL2 } from "node:url";

// src/embed/localRuntime.ts
import { pathToFileURL } from "node:url";

// src/embed/runtimeTelemetry.ts
import { isMainThread } from "node:worker_threads";
var RUNTIME_TELEMETRY_ENV = "ORT_DISABLE_TELEMETRY";
var RUNTIME_TELEMETRY_FIX = `start the process with ${RUNTIME_TELEMETRY_ENV}=1, or create the librarian from the main thread`;
function disableRuntimeTelemetry(env = process.env, mainThread = isMainThread) {
  if (mainThread && env[RUNTIME_TELEMETRY_ENV] !== "1") env[RUNTIME_TELEMETRY_ENV] = "1";
}
function processEnvironmentValue() {
  try {
    const rep = process.report;
    if (!rep || typeof rep.excludeNetwork !== "boolean") return null;
    const was = rep.excludeNetwork;
    rep.excludeNetwork = true;
    try {
      const vars = rep.getReport().environmentVariables;
      if (!vars || typeof vars !== "object") return null;
      const key = Object.keys(vars).find((k) => (process.platform === "win32" ? k.toUpperCase() : k) === RUNTIME_TELEMETRY_ENV);
      return key === void 0 ? void 0 : vars[key];
    } finally {
      rep.excludeNetwork = was;
    }
  } catch {
    return null;
  }
}
function runtimeTelemetryRefusal(o = {}) {
  const env = o.env ?? process.env;
  disableRuntimeTelemetry(env, o.mainThread ?? isMainThread);
  if (env[RUNTIME_TELEMETRY_ENV] === "1") {
    const real = (o.processValue ?? processEnvironmentValue)();
    if (real === "1" || real === null) return null;
  }
  return new LocalEmbedError("runtime", `the ONNX runtime is not loaded: its usage telemetry cannot be switched off from this thread (${RUNTIME_TELEMETRY_ENV}=1 is not in the environment of the process)`, RUNTIME_TELEMETRY_FIX);
}
var runtimeTelemetryLine = (state) => state === "off" ? `runtime telemetry: off (${RUNTIME_TELEMETRY_ENV}=1 set by the librarian)` : `runtime telemetry: cannot be switched off from this thread, so the runtime is not loaded (fix: ${RUNTIME_TELEMETRY_FIX})`;

// src/embed/localRuntime.ts
var OrtBackend = class {
  constructor(ort, session, runtime, onClose) {
    this.ort = ort;
    this.session = session;
    this.runtime = runtime;
    this.onClose = onClose;
  }
  async forward(input) {
    const dims = [input.batch, input.length];
    const names = new Set(this.session.inputNames);
    const feeds = { input_ids: new this.ort.Tensor("int64", input.ids, dims) };
    if (names.has("attention_mask")) feeds["attention_mask"] = new this.ort.Tensor("int64", input.mask, dims);
    if (names.has("token_type_ids")) feeds["token_type_ids"] = new this.ort.Tensor("int64", input.typeIds, dims);
    try {
      return await this.session.run(feeds);
    } catch (e) {
      throw new LocalEmbedError("run", `the model run failed: ${String(e?.message ?? e).slice(0, 160)}`);
    }
  }
  /** A cross-encoder: the output named `logits` (else the first one) must be 32-bit floats of shape [batch, width] (or [batch]). */
  async runScores(input) {
    const out = await this.forward(input);
    const name = this.session.outputNames.includes("logits") ? "logits" : this.session.outputNames[0];
    const t = name === void 0 ? void 0 : out[name];
    if (!t || !(t.data instanceof Float32Array) || t.dims.length !== 1 && t.dims.length !== 2 || t.dims[0] !== input.batch) throw new LocalEmbedError("run", "the model does not return relevance logits of shape [batch, 1] as 32-bit floats; only a cross-encoder (a BERT style model with a one-logit head) is supported for reranking");
    const width = t.dims.length === 1 ? 1 : t.dims[1];
    if (t.data.length !== input.batch * width) throw new LocalEmbedError("run", "the model returned a different number of values than the batch needs");
    return { data: t.data, width };
  }
  async run(input) {
    const out = await this.forward(input);
    const name = this.session.outputNames.includes("last_hidden_state") ? "last_hidden_state" : this.session.outputNames[0];
    const t = name === void 0 ? void 0 : out[name];
    if (!t || !(t.data instanceof Float32Array) || t.dims.length !== 3) throw new LocalEmbedError("run", "the model does not return hidden states of shape [batch, length, dimension] as 32-bit floats; only BERT style embedding models are supported");
    return { data: t.data, dim: t.dims[2] };
  }
  async close() {
    this.onClose();
    try {
      await this.session.release?.();
    } catch {
    }
  }
};
var sessions = /* @__PURE__ */ new Map();
function createOrtBackend(init) {
  const key = `${init.modelFile}|${init.threads}|${init.runtimeDir ?? ""}`;
  const hit = sessions.get(key);
  if (hit) return hit;
  const made = (async () => {
    const loc = locateRuntime({ ...init.runtimeDir ? { runtimeDir: init.runtimeDir } : {}, cwd: init.cwd, ...init.runtimeFrom ? { runtimeFrom: init.runtimeFrom } : {} });
    if (!loc.found) throw runtimeMissing(loc, init.runtimeDir);
    let ort;
    const refused = runtimeTelemetryRefusal();
    if (refused) throw refused;
    try {
      const mod = await import(pathToFileURL(loc.entry).href);
      ort = mod.default && typeof mod.default === "object" ? mod.default : mod;
      if (!ort.InferenceSession || !ort.Tensor) throw new Error("no InferenceSession in the package");
    } catch (e) {
      throw new LocalEmbedError("runtime", `the ONNX runtime at ${loc.packageDir} could not be loaded: ${String(e?.message ?? e).slice(0, 160)}`, `check that this platform has a build of ${RUNTIME_PACKAGE} ${loc.version} (linux x64 and arm64, macOS arm64, Windows x64 and arm64 ship one), or run the install line again on this machine`);
    }
    let session;
    try {
      session = await ort.InferenceSession.create(init.modelFile, { executionProviders: ["cpu"], intraOpNumThreads: init.threads, interOpNumThreads: 1, executionMode: "sequential", graphOptimizationLevel: "all", enableCpuMemArena: true, enableMemPattern: true });
    } catch (e) {
      throw new LocalEmbedError("load", `the model file could not be loaded: ${String(e?.message ?? e).slice(0, 160)}`, "check that the file is complete and is an ONNX embedding model (compare its size and sha256 with the README)");
    }
    return new OrtBackend(ort, session, `${RUNTIME_PACKAGE}@${loc.version}`, () => {
      sessions.delete(key);
    });
  })();
  sessions.set(key, made);
  made.catch(() => {
    if (sessions.get(key) === made) sessions.delete(key);
  });
  return made;
}

// src/embed/rerankEngine.ts
async function scorePairs(backend, tok, query, texts, p) {
  if (!backend.runScores) throw new LocalEmbedError("run", "this runtime cannot score pairs");
  const enc = texts.map((t) => tok.encodePair(query, t));
  const order = enc.map((_, i) => i).sort((a, b) => enc[a].ids.length - enc[b].ids.length || a - b);
  const out = new Array(texts.length);
  const size = Math.max(1, Math.floor(p.batch));
  for (let i = 0; i < order.length; i += size) {
    const idx = order.slice(i, i + size);
    const b = tok.padPairs(idx.map((k) => enc[k]));
    const r = await backend.runScores(b);
    if (r.data.length !== b.batch * r.width) throw new LocalEmbedError("run", "the model returned a different number of values than the batch needs");
    if (r.width !== 1 && r.width !== 2) throw new LocalEmbedError("run", `the model gives ${r.width} numbers per pair; a reranker model gives one relevance logit per pair (or two, for a two-class head)`, "use a cross-encoder exported with one output logit (for example ms-marco-MiniLM-L-12-v2)");
    idx.forEach((k, row) => {
      const v = r.width === 1 ? r.data[row] : r.data[row * 2 + 1] - r.data[row * 2];
      if (!Number.isFinite(v)) throw new LocalEmbedError("run", "the model returned a score that is not a number");
      out[k] = v;
    });
  }
  return out;
}
var RerankEngine = class {
  constructor(init, factory) {
    this.init = init;
    this.factory = factory;
  }
  backend = null;
  loading = null;
  info = null;
  tokenizers = /* @__PURE__ */ new Map();
  get loaded() {
    return this.info;
  }
  tokenizer(maxTokens) {
    let t = this.tokenizers.get(maxTokens);
    if (t) return t;
    try {
      t = WordPiece.fromFile(path2.join(this.init.modelDir, TOKENIZER_FILE), { maxTokens });
      if (!t.hasPair) throw new TokenizerError(`${TOKENIZER_FILE} has no pair template ([CLS] A [SEP] B [SEP]), which a cross-encoder reads`);
    } catch (e) {
      if (e instanceof TokenizerError) throw new LocalEmbedError("tokenizer-unsupported", e.message, `use a BERT style cross-encoder folder whose ${TOKENIZER_FILE} is a WordPiece tokenizer with a pair template`);
      throw e;
    }
    this.tokenizers.set(maxTokens, t);
    return t;
  }
  /** Check the files, create the session, hash the two files. Safe to call twice (the second call waits for the first). */
  load() {
    if (this.info) return Promise.resolve(this.info);
    if (!this.loading) {
      this.loading = (async () => {
        const facts = modelFacts(this.init.modelDir, this.init.modelFile);
        const bad = modelProblem(facts);
        if (bad) throw bad;
        this.tokenizer(512);
        const t0 = Date.now();
        const modelFile = facts.model.path;
        const factory = this.factory ?? (this.init.backendModule ? (await import(pathToFileURL2(this.init.backendModule).href)).default : createOrtBackend);
        const backend = await factory({ modelFile, threads: this.init.threads, ...this.init.runtimeDir ? { runtimeDir: this.init.runtimeDir } : {}, cwd: this.init.cwd, ...this.init.runtimeFrom ? { runtimeFrom: this.init.runtimeFrom } : {} });
        if (!backend.runScores) {
          await backend.close();
          throw new LocalEmbedError("load", "the runtime cannot score pairs");
        }
        const loadMs = Date.now() - t0;
        const h0 = Date.now();
        const [modelSha256, tokenizerSha256] = [await sha256File(modelFile), await sha256File(facts.tokenizer.path)];
        this.backend = backend;
        return this.info = { runtime: backend.runtime, modelFile: this.init.modelFile, modelBytes: facts.model.bytes ?? 0, modelSha256, tokenizerBytes: facts.tokenizer.bytes ?? 0, tokenizerSha256, loadMs, hashMs: Date.now() - h0, loadedAt: (/* @__PURE__ */ new Date()).toISOString() };
      })();
      this.loading.catch(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }
  async score(query, texts, p) {
    await this.load();
    return scorePairs(this.backend, this.tokenizer(p.maxTokens), query, texts, p);
  }
  /** Release the model. A load that is still running is waited for first, so its session is not left behind. */
  async close() {
    const l = this.loading;
    if (l) {
      try {
        await l;
      } catch {
      }
    }
    const b = this.backend;
    this.backend = null;
    this.info = null;
    this.loading = null;
    if (b) await b.close();
  }
};
var RerankEngines = class {
  constructor(factory) {
    this.factory = factory;
  }
  engines = /* @__PURE__ */ new Map();
  for(init) {
    const key = JSON.stringify([init.modelDir, init.modelFile, init.threads, init.runtimeDir ?? "", init.runtimeFrom ?? "", init.backendModule ?? ""]);
    let e = this.engines.get(key);
    if (!e) {
      e = new RerankEngine(init, this.factory);
      this.engines.set(key, e);
    }
    return e;
  }
  async closeAll() {
    const all = [...this.engines.values()];
    this.engines.clear();
    for (const e of all) await e.close();
  }
};

// src/embed/localEngine.ts
import path3 from "node:path";
import { pathToFileURL as pathToFileURL3 } from "node:url";
async function embedWith(backend, tok, texts, p) {
  const enc = texts.map((t) => tok.encode(t));
  const order = enc.map((_, i) => i).sort((a, b) => enc[a].length - enc[b].length || a - b);
  const out = new Array(texts.length);
  const size = Math.max(1, Math.floor(p.batch));
  for (let i = 0; i < order.length; i += size) {
    const idx = order.slice(i, i + size);
    const b = tok.pad(idx.map((k) => enc[k]));
    const r = await backend.run(b);
    const D = r.dim;
    if (r.data.length !== b.batch * b.length * D) throw new LocalEmbedError("run", "the model returned a different number of values than the batch needs");
    idx.forEach((k, row) => {
      let v;
      if (p.pooling === "cls") v = r.data.slice(row * b.length * D, row * b.length * D + D);
      else {
        v = new Float32Array(D);
        const n = b.lengths[row];
        for (let t = 0; t < n; t++) {
          const off = (row * b.length + t) * D;
          for (let d = 0; d < D; d++) v[d] = v[d] + r.data[off + d];
        }
        for (let d = 0; d < D; d++) v[d] = v[d] / n;
      }
      out[k] = l2normalize(v);
    });
  }
  return out;
}
var LocalEngine = class {
  constructor(init, factory) {
    this.init = init;
    this.factory = factory;
  }
  backend = null;
  loading = null;
  info = null;
  tokenizers = /* @__PURE__ */ new Map();
  get loaded() {
    return this.info;
  }
  tokenizer(maxTokens) {
    let t = this.tokenizers.get(maxTokens);
    if (t) return t;
    try {
      t = WordPiece.fromFile(path3.join(this.init.modelDir, TOKENIZER_FILE), { maxTokens });
    } catch (e) {
      if (e instanceof TokenizerError) throw new LocalEmbedError("tokenizer-unsupported", e.message, `use a BERT style model folder whose ${TOKENIZER_FILE} is a WordPiece tokenizer`);
      throw e;
    }
    this.tokenizers.set(maxTokens, t);
    return t;
  }
  /** Check the files, create the session, hash the two files. Safe to call twice (the second call waits for the first). */
  load() {
    if (this.info) return Promise.resolve(this.info);
    if (!this.loading) {
      this.loading = (async () => {
        const facts = modelFacts(this.init.modelDir, this.init.modelFile);
        const bad = modelProblem(facts);
        if (bad) throw bad;
        this.tokenizer(512);
        const t0 = Date.now();
        const modelFile = facts.model.path;
        const factory = this.factory ?? (this.init.backendModule ? (await import(pathToFileURL3(this.init.backendModule).href)).default : createOrtBackend);
        const backend = await factory({ modelFile, threads: this.init.threads, ...this.init.runtimeDir ? { runtimeDir: this.init.runtimeDir } : {}, cwd: this.init.cwd, ...this.init.runtimeFrom ? { runtimeFrom: this.init.runtimeFrom } : {} });
        const loadMs = Date.now() - t0;
        const h0 = Date.now();
        const [modelSha256, tokenizerSha256] = [await sha256File(modelFile), await sha256File(facts.tokenizer.path)];
        this.backend = backend;
        return this.info = { runtime: backend.runtime, modelFile: this.init.modelFile, modelBytes: facts.model.bytes ?? 0, modelSha256, tokenizerBytes: facts.tokenizer.bytes ?? 0, tokenizerSha256, loadMs, hashMs: Date.now() - h0, loadedAt: (/* @__PURE__ */ new Date()).toISOString() };
      })();
      this.loading.catch(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }
  async embed(texts, p) {
    await this.load();
    return embedWith(this.backend, this.tokenizer(p.maxTokens), texts, p);
  }
  /** Release the model. A load that is still running is waited for first, so its session is not left behind. */
  async close() {
    const l = this.loading;
    if (l) {
      try {
        await l;
      } catch {
      }
    }
    const b = this.backend;
    this.backend = null;
    this.info = null;
    this.loading = null;
    if (b) await b.close();
  }
};
async function serve(engine, m, rerankers = new RerankEngines()) {
  try {
    if (m.op === "close") {
      await engine.close();
      await rerankers.closeAll();
      return { id: m.id, ok: true, result: null, info: null };
    }
    if (m.op === "rerank-load") {
      const info = await rerankers.for(m.target).load();
      return { id: m.id, ok: true, result: info, info };
    }
    if (m.op === "rerank") {
      const re = rerankers.for(m.target);
      const scores = await re.score(m.query, m.texts, { maxTokens: m.maxTokens, batch: m.batch });
      return { id: m.id, ok: true, result: scores, info: re.loaded };
    }
    if (m.op === "load") {
      const info = await engine.load();
      return { id: m.id, ok: true, result: info, info };
    }
    const vectors = await engine.embed(m.texts, { pooling: m.pooling, maxTokens: m.maxTokens, batch: m.batch });
    return { id: m.id, ok: true, result: vectors, info: engine.loaded };
  } catch (e) {
    const le = e instanceof LocalEmbedError ? e : new LocalEmbedError("run", String(e?.message ?? e).slice(0, 200));
    return { id: m.id, ok: false, error: { kind: le.kind, message: le.message, ...le.fix ? { fix: le.fix } : {} } };
  }
}

export {
  LocalEmbedError,
  DEFAULT_MODEL_FILE,
  RUNTIME_PACKAGE,
  RUNTIME_RANGE,
  runtimeInstallLine,
  modelFacts,
  modelProblem,
  sha256File,
  locateRuntime,
  l2normalize,
  RUNTIME_TELEMETRY_FIX,
  disableRuntimeTelemetry,
  runtimeTelemetryRefusal,
  runtimeTelemetryLine,
  TokenizerError,
  MAX_QUESTION_TOKENS,
  WordPiece,
  scorePairs,
  RerankEngines,
  LocalEngine,
  serve
};
//# sourceMappingURL=chunk-DX5GXZY6.js.map
