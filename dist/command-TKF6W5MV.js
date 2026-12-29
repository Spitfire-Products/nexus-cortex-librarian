import {
  CONTRACT_VERSION,
  createLibrarian
} from "./chunk-DLGBA5HP.js";
import {
  libraryStatus
} from "./chunk-3PFDHUJM.js";
import {
  VERSION
} from "./chunk-H7L7Z77C.js";
import "./chunk-3X6XY3NN.js";
import {
  LibrarianError,
  closeLocalEmbedders,
  excludeProblem,
  graphActive,
  guarding,
  loadConfig,
  noticeOf,
  redactStrings,
  storeRoot
} from "./chunk-QIXA45G5.js";
import "./chunk-RRHMZRWC.js";
import "./chunk-GWO4SI2K.js";
import "./chunk-DX5GXZY6.js";
import "./chunk-6AC6YFER.js";
import "./chunk-6L7YXRPE.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-5BM2ABLE.js";
import "./chunk-KZNICVLK.js";
import "./chunk-KMMJQDIJ.js";
import "./chunk-3SYJYB7Y.js";

// src/http/command.ts
import fs2 from "node:fs";

// src/http/keys.ts
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
var KEY_PREFIX = "nlk_";
var KEY_RE = /^nlk_([0-9a-f]{10})_([A-Za-z0-9_-]{43})$/;
var DAY_MS = 864e5;
function keysFilePath(env = process.env) {
  if (env.LIBRARIAN_KEYS_FILE) return path.resolve(env.LIBRARIAN_KEYS_FILE);
  return path.join(env.CORTEX_HOME || env.HOME || os.homedir(), ".cortex", "librarian-keys.json");
}
var usePathOf = (file) => file.replace(/\.json$/, "") + ".use.json";
var hashKey = (salt, key) => crypto.createHash("sha256").update(salt).update(key, "utf8").digest();
function writeSecret(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(tmp, text, { mode: 384, flag: "wx" });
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
var KEY_LOCK_WAIT_MS = 1e4;
var KEY_LOCK_STALE_MS = 5e3;
var KEY_LOCK_UNKNOWN_STALE_MS = 6e4;
var sleepSync = (ms) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};
function holderOf(text) {
  const m = /^([1-9]\d{0,9})\n/.exec(text);
  const pid = m ? Number(m[1]) : 0;
  if (!pid || pid > 2147483647 || pid === process.pid) return "unknown";
  try {
    process.kill(pid, 0);
    return "running";
  } catch (e) {
    const code = e.code;
    return code === "ESRCH" ? "gone" : code === "EPERM" ? "running" : "unknown";
  }
}
function leftBehind(lock) {
  const age = Date.now() - fs.statSync(lock).mtimeMs;
  let text = "";
  try {
    text = fs.readFileSync(lock, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") throw e;
  }
  const holder = holderOf(text);
  return holder === "running" ? false : age > (holder === "gone" ? KEY_LOCK_STALE_MS : KEY_LOCK_UNKNOWN_STALE_MS);
}
function removeLeftLock(lock) {
  const guard = `${lock}.takeover`;
  let fd;
  try {
    fd = fs.openSync(guard, "wx", 384);
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    try {
      if (Date.now() - fs.statSync(guard).mtimeMs > KEY_LOCK_UNKNOWN_STALE_MS) fs.unlinkSync(guard);
    } catch {
    }
    return false;
  }
  try {
    if (!leftBehind(lock)) return false;
    fs.unlinkSync(lock);
    return true;
  } catch {
    return false;
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
    }
    try {
      fs.unlinkSync(guard);
    } catch {
    }
  }
}
function withKeyLock(file, fn) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 448 });
  const lock = `${file}.lock`;
  const own = `${process.pid}
${crypto.randomBytes(8).toString("hex")}
`;
  const t0 = Date.now();
  let fd;
  while (fd === void 0) {
    try {
      fd = fs.openSync(lock, "wx", 384);
      fs.writeSync(fd, own);
    } catch (e) {
      if (fd !== void 0) {
        try {
          fs.closeSync(fd);
          fs.unlinkSync(lock);
        } catch {
        }
        throw e;
      }
      if (e.code !== "EEXIST") throw e;
      let left = false;
      try {
        left = leftBehind(lock);
      } catch {
        continue;
      }
      if (left && removeLeftLock(lock)) continue;
      if (Date.now() - t0 > KEY_LOCK_WAIT_MS) throw new Error("The key file is locked by another nexus-librarian command that has not finished; try again in a moment.");
      sleepSync(5 + Math.floor(Math.random() * 20));
    }
  }
  try {
    return fn();
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
    }
    try {
      if (fs.readFileSync(lock, "utf8") === own) fs.unlinkSync(lock);
    } catch {
    }
  }
}
function readKeyFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return { version: 1, keys: [] };
    throw e;
  }
  let j;
  try {
    j = JSON.parse(raw);
  } catch {
    throw new Error("The key file is not valid JSON; it was not changed. Fix or remove it by hand.");
  }
  const keys = j?.keys;
  if (!Array.isArray(keys)) throw new Error('The key file has no "keys" list; it was not changed.');
  return { version: 1, keys: keys.filter((k) => !!k && typeof k.id === "string" && typeof k.salt === "string" && typeof k.hash === "string" && Array.isArray(k.libraries)) };
}
var statusOf = (k, now) => k.revoked ? "revoked" : k.expires && !(Date.parse(k.expires) > now) ? "expired" : "active";
var dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
function addKey(file, o, now = Date.now()) {
  if (!o.libraries.length) throw new Error("A key needs at least one library.");
  return withKeyLock(file, () => addKeyLocked(file, o, now));
}
function addKeyLocked(file, o, now) {
  const kf = readKeyFile(file);
  let id;
  do {
    id = crypto.randomBytes(5).toString("hex");
  } while (kf.keys.some((k) => k.id === id));
  const key = `${KEY_PREFIX}${id}_${crypto.randomBytes(32).toString("base64url")}`;
  const salt = crypto.randomBytes(16);
  const record = { id, label: (o.label ?? "").slice(0, 120), libraries: [...new Set(o.libraries)], created: new Date(now).toISOString(), expires: o.expiresDays !== void 0 ? new Date(now + o.expiresDays * DAY_MS).toISOString() : null, revoked: null, salt: salt.toString("hex"), hash: hashKey(salt, key).toString("hex") };
  kf.keys.push(record);
  writeSecret(file, JSON.stringify(kf, null, 2) + "\n");
  const { salt: _s, hash: _h, ...pub } = record;
  void _s;
  void _h;
  return { key, record: pub };
}
function listKeys(file, now = Date.now()) {
  let use = {};
  try {
    use = JSON.parse(fs.readFileSync(usePathOf(file), "utf8"));
  } catch {
  }
  return readKeyFile(file).keys.map((k) => ({ id: k.id, label: k.label, libraries: [...k.libraries], created: k.created, lastUsed: typeof use[k.id] === "string" ? use[k.id] : null, expires: k.expires, revoked: k.revoked, status: statusOf(k, now) }));
}
function revokeKey(file, id, now = Date.now()) {
  return withKeyLock(file, () => {
    const kf = readKeyFile(file);
    const k = kf.keys.find((x) => x.id === id);
    if (!k) return false;
    if (!k.revoked) {
      k.revoked = new Date(now).toISOString();
      writeSecret(file, JSON.stringify(kf, null, 2) + "\n");
      if (!readKeyFile(file).keys.some((x) => x.id === id && x.revoked)) throw new Error(`Key ${id} could not be revoked: the key file did not keep the change. Try again.`);
    }
    return true;
  });
}
var KeyStore = class {
  constructor(file, now = Date.now) {
    this.file = file;
    this.now = now;
    const salt = crypto.randomBytes(16);
    this.standIn = { id: "0000000000", label: "", libraries: [], created: "", expires: null, revoked: null, salt: salt.toString("hex"), hash: crypto.randomBytes(32).toString("hex") };
  }
  cache = null;
  used = /* @__PURE__ */ new Map();
  standIn;
  load() {
    let sig = "none";
    try {
      const st = fs.statSync(this.file);
      sig = `${st.mtimeMs}:${st.size}`;
    } catch {
    }
    if (this.cache?.sig === sig) return this.cache.keys;
    let keys = /* @__PURE__ */ new Map();
    try {
      keys = new Map(readKeyFile(this.file).keys.map((k) => [k.id, k]));
    } catch {
    }
    this.cache = { sig, keys };
    return keys;
  }
  /** how many keys can open something right now */
  activeCount() {
    const t = this.now();
    return [...this.load().values()].filter((k) => statusOf(k, t) === "active").length;
  }
  /** The key a request presented (the text after `Bearer `), or null. Every outcome takes the same steps. */
  check(presented) {
    const text = typeof presented === "string" ? presented : "";
    const m = KEY_RE.exec(text);
    const rec = (m ? this.load().get(m[1]) : void 0) ?? this.standIn;
    const real = rec !== this.standIn && !!m;
    const got = hashKey(Buffer.from(rec.salt, "hex"), text);
    const want = Buffer.from(rec.hash, "hex");
    const same = want.length === got.length && crypto.timingSafeEqual(got, want);
    const live = statusOf(rec, this.now()) === "active";
    if (!(same && real && live)) return null;
    this.touch(rec.id);
    return { id: rec.id, libraries: rec.libraries };
  }
  /** remember the day a key was used (one write a day per key, never on the request's path) */
  touch(id) {
    const day = dayOf(this.now());
    if (this.used.get(id) === day) return;
    this.used.set(id, day);
    setImmediate(() => {
      try {
        let u = {};
        try {
          u = JSON.parse(fs.readFileSync(usePathOf(this.file), "utf8"));
        } catch {
        }
        u[id] = day;
        writeSecret(usePathOf(this.file), JSON.stringify(u) + "\n");
      } catch {
      }
    });
  }
};

// src/http/server.ts
import crypto3 from "node:crypto";
import http from "node:http";

// src/http/limits.ts
var RateLimiter = class {
  constructor(limit, windowMs, now = Date.now, maxBuckets = 5e4) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.maxBuckets = maxBuckets;
  }
  buckets = /* @__PURE__ */ new Map();
  /** one request: `{ ok: true }`, or `{ ok: false, retryAfterSec }` (at least 1) when the window is used up */
  hit(name) {
    const t = this.now();
    let b = this.buckets.get(name);
    if (!b || t - b.windowStart >= this.windowMs) {
      if (this.buckets.size >= this.maxBuckets) this.sweep(t);
      b = { windowStart: t, count: 0 };
      this.buckets.set(name, b);
    }
    b.count++;
    if (b.count > this.limit) return { ok: false, retryAfterSec: Math.max(1, Math.ceil((b.windowStart + this.windowMs - t) / 1e3)) };
    return { ok: true };
  }
  /** has the caller already used up the window (without counting a request)? */
  full(name) {
    const b = this.buckets.get(name);
    return !!b && this.now() - b.windowStart < this.windowMs && b.count >= this.limit;
  }
  sweep(t) {
    for (const [k, b] of this.buckets) if (t - b.windowStart >= this.windowMs) this.buckets.delete(k);
    if (this.buckets.size >= this.maxBuckets) this.buckets.clear();
  }
};

// src/http/page.ts
import crypto2 from "node:crypto";
var STYLE = `
:root{color-scheme:light dark;--bg:#f7f7f5;--fg:#1c1c1a;--mut:#62625c;--line:#d6d6cf;--card:#fff;--acc:#1f5f8b}
@media (prefers-color-scheme:dark){:root{--bg:#161614;--fg:#ececE6;--mut:#a3a39a;--line:#34342f;--card:#1f1f1c;--acc:#7db7e0}}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:52rem;margin:0 auto;padding:1.5rem 1rem 4rem}h1{font-size:1.25rem;margin:0 0 .25rem}p.sub{margin:0 0 1rem;color:var(--mut)}
form,.row{display:flex;flex-wrap:wrap;gap:.5rem;margin-bottom:.75rem}label{display:flex;align-items:center;gap:.4rem;color:var(--mut);font-size:.9rem}
input,select,button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:.45rem .6rem}
input[type=search],input[type=password]{flex:1 1 14rem}button{cursor:pointer;background:var(--acc);color:#fff;border-color:var(--acc)}button.plain{background:var(--card);color:var(--fg);border-color:var(--line)}
button:disabled{opacity:.5;cursor:default}.msg{color:var(--mut);margin:.5rem 0}.err{color:#b3261e}
.answer,.hit{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:.75rem 1rem;margin:.75rem 0}.answer pre,.hit pre{white-space:pre-wrap;word-break:break-word;font:inherit;margin:.4rem 0 0}
.cite{font-weight:600}.meta{color:var(--mut);font-size:.85rem}.src{margin:.5rem 0 0;padding-left:1.2rem;color:var(--mut);font-size:.9rem}[hidden]{display:none}
`.trim();
var SCRIPT = `
"use strict";
(function () {
  var key = "";
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function say(text, bad) { var m = $("msg"); m.textContent = text; m.className = bad ? "msg err" : "msg"; }
  function call(method, path, body) {
    var h = { "Authorization": "Bearer " + key };
    if (body !== undefined) h["Content-Type"] = "application/json";
    return fetch(path, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j && j.message ? j.message : "HTTP " + r.status); e.status = r.status; throw e; } return j; });
    });
  }
  function loadLibraries() {
    say("Loading libraries...");
    return call("GET", "/v1/libraries").then(function (j) {
      var s = $("library"); while (s.firstChild) s.removeChild(s.firstChild);
      var all = el("option", "", "All my libraries"); all.value = ""; s.appendChild(all);
      (j.libraries || []).forEach(function (l) { var o = el("option", "", l.title + " (" + l.passages + " passages)"); o.value = l.id; s.appendChild(o); });
      $("search").hidden = false; say((j.libraries || []).length + " librar" + ((j.libraries || []).length === 1 ? "y" : "ies") + " available.");
    }).catch(function (e) { $("search").hidden = true; say(e.status === 401 ? "That key was not accepted." : "Could not load the libraries: " + e.message, true); });
  }
  function showHit(h) {
    var box = el("div", "hit");
    box.appendChild(el("div", "cite", h.cite || h.rel));
    box.appendChild(el("div", "meta", "score " + h.score + " - " + h.library));
    box.appendChild(el("pre", "", h.text));
    if (h.open && h.open.token) {
      var b = el("button", "plain", "Where is this?"); b.type = "button";
      b.addEventListener("click", function () { call("GET", "/v1/open?hit=" + encodeURIComponent(h.open.token)).then(function (o) { var p = el("div", "meta", o.hint + " (" + o.library + ": " + o.rel + ")"); b.replaceWith(p); }).catch(function (e) { say(e.message, true); }); });
      box.appendChild(b);
    }
    return box;
  }
  function run(ev) {
    ev.preventDefault();
    var q = $("q").value.trim(); if (!q) return;
    var out = $("out"); while (out.firstChild) out.removeChild(out.firstChild);
    var lib = $("library").value; var explain = $("explain").checked; var body = lib ? { library: lib } : {};
    say("Searching...");
    var path = explain ? "/v1/answer" : "/v1/search"; if (explain) body.question = q; else body.query = q;
    call("POST", path, body).then(function (j) {
      if (j.answer) {
        var a = el("div", "answer"); a.appendChild(el("div", "meta", "Answer (" + j.answer.mode + ")")); a.appendChild(el("pre", "", j.answer.text));
        if (j.answer.note) a.appendChild(el("div", "meta", j.answer.note));
        out.appendChild(a);
      }
      (j.hits || []).forEach(function (h) { out.appendChild(showHit(h)); });
      say((j.hits || []).length ? (j.hits.length + " passage" + (j.hits.length === 1 ? "" : "s") + " in " + j.took + " ms.") : "No passage matches that question.");
    }).catch(function (e) { say(e.status === 401 ? "That key was not accepted." : e.message, true); });
  }
  $("keyform").addEventListener("submit", function (ev) { ev.preventDefault(); key = $("key").value.trim(); $("key").value = ""; if (key) loadLibraries(); });
  $("search").addEventListener("submit", run);
})();
`.trim();
var BODY = `<main>
<h1>Library search</h1>
<p class="sub">Search the libraries your key can read. The key stays in this page's memory only: reload and it is gone.</p>
<form id="keyform" autocomplete="off"><input id="key" type="password" placeholder="API key (nlk_...)" aria-label="API key" autocomplete="off"><button type="submit">Use key</button></form>
<form id="search" hidden><input id="q" type="search" placeholder="Ask a question or type a few words" aria-label="Question" maxlength="500" autocomplete="off"><select id="library" aria-label="Library"></select>
<label><input id="explain" type="checkbox"> Explain (cited answer)</label><button type="submit">Search</button></form>
<p id="msg" class="msg" role="status"></p>
<div id="out"></div>
</main>`;
var sha = (s) => `'sha256-${crypto2.createHash("sha256").update(s, "utf8").digest("base64")}'`;
var PAGE_CSP = `default-src 'none'; script-src ${sha(SCRIPT)}; style-src ${sha(STYLE)}; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
var PAGE_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Library search</title>
<style>${STYLE}</style></head>
<body>${BODY}
<script>${SCRIPT}</script></body></html>
`;

// src/http/server.ts
var DEFAULT_LIMITS = { bodyBytes: 64 * 1024, queryChars: 500, maxK: 20, ratePerKey: 60, ratePerAddress: 120, failedPerAddress: 20, refusedPerAddress: 60, windowMs: 6e4, requestTimeoutMs: 3e4, headersTimeoutMs: 5e3, keepAliveMs: 5e3, maxConnections: 128, openTtlMs: 15 * 6e4, openPerKey: 500, openTotal: 2e4 };
var DEFAULT_PORT = 7437;
function parseCorsOrigin(text) {
  const t = text.trim();
  if (t === "*" || t === "null") throw new Error(`--cors-origin cannot be "${t}": name the exact origin (for example https://app.example.com).`);
  if (/[*\s]/.test(t)) throw new Error(`--cors-origin "${t}" must name one exact origin, without a wildcard.`);
  let u;
  try {
    u = new URL(t);
  } catch {
    throw new Error(`--cors-origin "${t}" is not an origin (for example https://app.example.com).`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:" || u.origin !== t.replace(/\/$/, "")) throw new Error(`--cors-origin "${t}" must be just scheme, host and optional port (for example https://app.example.com).`);
  return u.origin;
}
var isLoopbackHost = (h) => h === "localhost" || h === "::1" || h === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(h);
function parseAllowedHost(text) {
  const t = text.trim().toLowerCase();
  if (!/^(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9.-]*[a-z0-9])?)$/.test(t)) throw new Error(`--allowed-host "${text.trim()}" must be a host name (for example library.example.com), without a scheme, a port or a path.`);
  return t;
}
var LOOPBACK_NAMES = /* @__PURE__ */ new Set(["127.0.0.1", "localhost", "[::1]"]);
function parseHostHeader(h) {
  if (typeof h !== "string" || h.length > 255) return null;
  const m = /^(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9][A-Za-z0-9.-]*)(?::(\d{1,5}))?$/.exec(h.trim());
  if (!m) return null;
  return { name: m[1].toLowerCase(), port: m[2] !== void 0 ? Number(m[2]) : null };
}
var SERVE_READER = { point: "person", role: "serve" };
var OpenTokens = class {
  constructor(ttl, perKey, total, now) {
    this.ttl = ttl;
    this.perKey = perKey;
    this.total = total;
    this.now = now;
  }
  m = /* @__PURE__ */ new Map();
  issue(e) {
    const t = this.now();
    const token = "ot_" + crypto3.randomBytes(18).toString("base64url");
    let mine = 0;
    for (const v of this.m.values()) if (v.kid === e.kid) mine++;
    if (mine >= this.perKey) {
      for (const [k, v] of this.m) if (v.kid === e.kid) {
        this.m.delete(k);
        break;
      }
    }
    if (this.m.size >= this.total) {
      for (const [k, v] of this.m) if (v.expires <= t) this.m.delete(k);
      if (this.m.size >= this.total) this.m.delete(this.m.keys().next().value);
    }
    this.m.set(token, { ...e, expires: t + this.ttl });
    return token;
  }
  get(kid, token) {
    const e = this.m.get(token);
    if (!e) return null;
    if (e.expires <= this.now()) {
      this.m.delete(token);
      return null;
    }
    return e.kid === kid ? e : null;
  }
};
var TOKEN_RE = /^ot_[A-Za-z0-9_-]{24}$/;
var HttpError = class extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
};
var bad = (code, message) => new HttpError(400, code, message);
var UNAUTHORIZED = { error: "unauthorized", message: "A valid API key is required (Authorization: Bearer <key>)." };
var ORIGIN_REFUSED = { error: "origin_not_allowed", message: "That origin is not allowed." };
var HOST_REFUSED = { error: "host_not_allowed", message: "This server does not answer to that host name." };
var NOT_FOUND = { error: "not_found", message: "No such route." };
var NO_HIT = { error: "not_found", message: "No such hit (it may have expired: search again)." };
var NO_ENTITY = { error: "not_found", message: "No such entity." };
var asInt = (v, what, max) => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,6}$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1) throw bad("invalid_argument", `${what} must be a whole number of at least 1.`);
  if (n > max) throw bad("invalid_argument", `${what} must be at most ${max}.`);
  return n;
};
var asFlag = (v, what) => {
  if (typeof v === "boolean") return v;
  if (v === "1" || v === "true") return true;
  if (v === "0" || v === "false") return false;
  throw bad("invalid_argument", `${what} must be true or false.`);
};
function parseParams(src, limits, wantAnswer) {
  const first = (...names) => {
    for (const n of names) if (src[n] !== void 0) return src[n];
    return void 0;
  };
  const q = first("query", "q", "question");
  if (typeof q !== "string" || !q.trim()) throw bad("invalid_argument", "A question is required (query).");
  if (q.length > limits.queryChars) throw bad("query_too_long", `The question must be at most ${limits.queryChars} characters.`);
  const p = { query: q, lexical: false, answer: wantAnswer, extractive: false, hosted: false };
  const lib = first("library", "corpus");
  if (lib !== void 0) {
    if (typeof lib !== "string" || !lib || lib.length > 200) throw bad("invalid_argument", "library must be a library id (a non-empty string).");
    p.library = lib;
  }
  if (src["k"] !== void 0) p.k = asInt(src["k"], "k", limits.maxK);
  if (src["dedupe"] !== void 0) {
    if (src["dedupe"] !== "none" && src["dedupe"] !== "document" && src["dedupe"] !== "stem") throw bad("invalid_argument", "dedupe must be 'none', 'document' or 'stem'.");
    p.dedupe = src["dedupe"];
  }
  if (src["perDocument"] !== void 0) p.perDocument = asInt(src["perDocument"], "perDocument", limits.maxK);
  if (src["allCopies"] !== void 0) p.allCopies = asFlag(src["allCopies"], "allCopies");
  if (src["lexical"] !== void 0) p.lexical = asFlag(src["lexical"], "lexical");
  if (!wantAnswer && src["answer"] !== void 0) p.answer = asFlag(src["answer"], "answer");
  if (src["exclude"] !== void 0) {
    const why = excludeProblem(src["exclude"]);
    if (why) throw bad("invalid_argument", why);
    p.exclude = src["exclude"];
  }
  if (src["mode"] !== void 0) {
    if (src["mode"] !== "auto" && src["mode"] !== "extractive") throw bad("invalid_argument", "mode must be 'auto' (the library's configuration decides, as on the command line) or 'extractive' (never ask a model).");
    p.extractive = src["mode"] === "extractive";
  }
  if (src["shape"] !== void 0) {
    if (src["shape"] !== "hosted") throw bad("invalid_argument", "shape must be 'hosted' or absent.");
    p.hosted = true;
  }
  return p;
}
function createHttpServer(o) {
  const limits = { ...DEFAULT_LIMITS, ...o.limits };
  const env = o.env ?? process.env;
  const now = o.now ?? Date.now;
  const host = o.host ?? "127.0.0.1";
  const cors = new Set((o.corsOrigins ?? []).map(parseCorsOrigin));
  const allowedHosts = new Set((o.allowedHosts ?? []).map(parseAllowedHost));
  const strictHost = isLoopbackHost(host) || allowedHosts.size > 0;
  const tlsFront = !isLoopbackHost(host) || allowedHosts.size > 0;
  const emit = o.log ?? ((line) => {
    process.stderr.write(line + "\n");
  });
  const keys = new KeyStore(o.keysFile, now);
  const byAddress = new RateLimiter(limits.ratePerAddress, limits.windowMs, now);
  const anonymous = new RateLimiter(limits.ratePerAddress, limits.windowMs, now);
  const refused = new RateLimiter(limits.refusedPerAddress, limits.windowMs, now);
  const byKey = new RateLimiter(limits.ratePerKey, limits.windowMs, now);
  const failed = new RateLimiter(limits.failedPerAddress, limits.windowMs, now);
  const tokens = new OpenTokens(limits.openTtlMs, limits.openPerKey, limits.openTotal, now);
  const config = () => o.config ?? loadConfig(env, o.cwd ?? process.cwd());
  const librarianFor = (key, extractiveOnly = false) => {
    const cfg0 = config();
    let cfg = cfg0;
    if (extractiveOnly) {
      const { answer: a, ...rest } = cfg0;
      cfg = a?.passages !== void 0 ? { ...rest, answer: { provider: "extractive", passages: a.passages } } : rest;
    }
    return { lib: createLibrarian({ config: cfg, env, allowedCorpora: key.libraries, reader: SERVE_READER, ...o.cwd ? { cwd: o.cwd } : {} }), cfg: cfg0 };
  };
  const scrub = (text, cfg) => {
    const roots = [...cfg.corpora.flatMap((c) => [c.root, ...c.paths]), storeRoot(cfg, env), env.HOME, env.CORTEX_HOME].filter((x) => typeof x === "string" && x.length > 3).sort((a, b) => b.length - a.length);
    let t = text;
    for (const r of roots) t = t.split(r).join("<server path>");
    return t;
  };
  const graphOn = () => {
    try {
      return graphActive(config(), env);
    } catch {
      return false;
    }
  };
  const health = () => ({ ok: true, version: VERSION, contractVersion: CONTRACT_VERSION });
  const statusCache = /* @__PURE__ */ new Map();
  const statusOf2 = (key) => {
    const t = now();
    const hit = statusCache.get(key.id);
    if (hit && t - hit.at < 1e4) return hit.body;
    let level = null;
    try {
      const s = libraryStatus(o.cwd ?? process.cwd(), { env, light: true, allowedCorpora: key.libraries }, config()).levelSummary;
      if (s) level = { level: s.level, atLevel: s.atLevel, answers: s.answers };
    } catch {
    }
    const body = { level };
    if (statusCache.size >= 1e3) statusCache.clear();
    statusCache.set(key.id, { at: t, body });
    return body;
  };
  const locOf = (l) => {
    const { src: _s, ...rest } = l;
    void _s;
    return rest;
  };
  const shapeHit = (h, lib, key, cfg) => {
    let hint = `Open ${h.rel.split("/").pop()}.`;
    let target = {};
    try {
      const t = lib.open(h);
      hint = t.hint;
      target = { ...t.page !== void 0 ? { page: t.page } : {}, ...t.sheet !== void 0 ? { sheet: t.sheet } : {}, ...t.range !== void 0 ? { range: t.range } : {}, ...t.kind ? { kind: t.kind } : {}, ...t.headingPath ? { headingPath: t.headingPath } : {} };
    } catch {
    }
    const token = tokens.issue({ kid: key.id, library: h.corpus, rel: h.rel, cite: h.cite, heading: h.heading, ...target.headingPath ? { headingPath: target.headingPath } : {}, start: h.start, end: h.end, ...h.loc?.page !== void 0 ? { page: h.loc.page } : {}, ...h.loc?.pageEnd !== void 0 ? { pageEnd: h.loc.pageEnd } : {}, ...h.loc?.sheet !== void 0 ? { sheet: h.loc.sheet } : {}, ...h.loc?.range !== void 0 ? { range: h.loc.range } : {}, hint: scrub(hint, cfg), text: h.text });
    return { n: h.n, library: h.corpus, rel: h.rel, docKey: h.docKey, heading: h.heading, start: h.start, end: h.end, text: h.text, score: h.score, via: h.via, cover: h.cover, cite: h.cite, ...h.copies?.length ? { copies: h.copies } : {}, ...h.loc ? { loc: locOf(h.loc) } : {}, open: { token, hint: scrub(hint, cfg), ...target.page !== void 0 ? { page: target.page } : {}, ...target.sheet !== void 0 ? { sheet: target.sheet } : {}, ...target.range !== void 0 ? { range: target.range } : {}, ...target.kind ? { kind: target.kind } : {} }, ...h.alsoIn ? { alsoIn: h.alsoIn } : {}, ...h.rerankScore !== void 0 ? { rerankScore: h.rerankScore } : {} };
  };
  const hostedResult = (h) => {
    const rel = String(h["rel"]);
    const name = rel.split("/").pop() ?? rel;
    const dot = name.lastIndexOf(".");
    const loc = h["loc"];
    return { chunkId: `${String(h["library"])}:${rel}:${String(h["start"])}-${String(h["end"])}`, documentId: `${String(h["library"])}:${rel}`, title: dot > 0 ? name.slice(0, dot) : name, kind: dot > 0 ? name.slice(dot + 1).toLowerCase() : "", ...loc?.page !== void 0 ? { page: loc.page } : {}, heading: h["heading"], passage: h["text"], drivePath: rel, score: h["score"], cite: h["cite"], ...h["rerankScore"] !== void 0 ? { rerank: h["rerankScore"] } : {} };
  };
  const notes = (r, cfg) => ({ ...r.note ? { note: scrub(r.note, cfg) } : {}, ...r.redaction ? { redaction: r.redaction } : {}, ...r.rerank ? { rerank: { ...r.rerank } } : {}, ...r.notExtracted?.length ? { notExtracted: r.notExtracted.map((x) => ({ library: x.corpus, pending: x.pending, total: x.total })) } : {} });
  const forPerson = (body) => {
    const g = guarding(env, o.cwd ?? process.cwd());
    const tokens2 = [];
    const hold = (v) => Array.isArray(v) ? v.map(hold) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "token" && typeof x === "string" ? tokens2.push(x) - 1 : hold(x)])) : v;
    const back = (v) => Array.isArray(v) ? v.map(back) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "token" && typeof x === "number" ? tokens2[x] : back(x)])) : v;
    const out = back(redactStrings(hold(body), g, SERVE_READER));
    const redaction = noticeOf(g);
    return redaction && !out.redaction ? { ...out, redaction } : out;
  };
  const graphFields = (r) => r.graph ? { graph: r.graph, related: r.related ?? [], ...r.graphNote ? { graphNote: r.graphNote } : {} } : {};
  const doSearch = async (key, p, withAnswer) => {
    const t0 = now();
    const { lib, cfg } = librarianFor(key, p.extractive);
    const opts = { ...p.k ? { k: p.k } : {}, ...p.library ? { corpus: p.library } : {}, ...p.dedupe ? { dedupe: p.dedupe } : {}, ...p.perDocument ? { perDocument: p.perDocument } : {}, ...p.allCopies ? { allCopies: true } : {}, ...p.lexical ? { lexical: true } : {}, ...p.exclude ? { exclude: p.exclude } : {} };
    const common = { query: p.query, library: p.library ?? null, corpus: p.library ?? null, corpora: [...key.libraries] };
    if (!withAnswer) {
      const r2 = await lib.search(p.query, opts);
      const hits2 = r2.hits.map((h) => shapeHit(h, lib, key, cfg));
      return { ...common, searched: r2.searched, hits: hits2, ...p.hosted ? { results: hits2.map(hostedResult) } : {}, ...r2.excludedUnknown ? { excludedUnknown: r2.excludedUnknown } : {}, ...notes(r2, cfg), ...graphFields(r2), took: now() - t0 };
    }
    const r = await lib.answer(p.query, opts);
    const hits = r.hits.map((h) => shapeHit(h, lib, key, cfg));
    const tokenOf = (n) => hits[n - 1]?.["open"]?.token;
    const sources = r.sources.map((s) => ({ n: s.n, rel: s.rel, heading: s.heading, start: s.start, end: s.end, cite: s.cite, ...s.loc ? { loc: locOf(s.loc) } : {}, ...tokenOf(s.n) ? { open: { token: tokenOf(s.n) } } : {} }));
    const answer = { text: r.answer.text, mode: r.answer.mode, ...r.answer.mode === "model" && cfg.answer?.model ? { model: cfg.answer.model } : {}, sources, ...r.answer.note ? { note: scrub(r.answer.note, cfg) } : {} };
    return { ...common, searched: r.searched, hits, answer, ...p.hosted ? { results: hits.map(hostedResult) } : {}, ...r.excludedUnknown ? { excludedUnknown: r.excludedUnknown } : {}, ...notes(r, cfg), ...graphFields(r), took: now() - t0 };
  };
  const hostOk = (req) => {
    if (!strictHost) return true;
    const h = parseHostHeader(req.headers.host);
    if (!h) return false;
    if (allowedHosts.has(h.name)) return true;
    const port = req.socket.localPort;
    return LOOPBACK_NAMES.has(h.name) && (h.port === port || h.port === null && port === 80);
  };
  const foreignOrigin = (req, origin) => {
    if (typeof origin === "string") {
      if (cors.has(origin)) return false;
      const h = req.headers.host;
      return !(typeof h === "string" && (origin === `http://${h.toLowerCase()}` || tlsFront && origin === `https://${h.toLowerCase()}`));
    }
    const site = req.headers["sec-fetch-site"];
    return (site === "cross-site" || site === "same-site") && req.headers["sec-fetch-mode"] !== "navigate";
  };
  const handle = async (req, res, ctx) => {
    const method = req.method ?? "GET";
    const send = (status, body, extra = {}) => {
      if (res.headersSent) return;
      const text = JSON.stringify(body);
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text), "content-security-policy": "default-src 'none'; frame-ancestors 'none'", ...extra });
      res.end(text);
    };
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Vary", "Authorization, Origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const addr = req.socket.remoteAddress ?? "unknown";
    const origin = req.headers.origin;
    const refuse = (status, body) => {
      const r = refused.hit(addr);
      if (!r.ok) return send(429, { error: "rate_limited", message: "Too many refused requests from this address." }, { "Retry-After": r.retryAfterSec });
      return send(status, body);
    };
    if (!hostOk(req)) return refuse(421, HOST_REFUSED);
    if (method !== "GET" && method !== "POST" && !(method === "OPTIONS" && cors.size)) return send(405, { error: "method_not_allowed", message: "Only GET and POST are served." }, { Allow: cors.size ? "GET, POST, OPTIONS" : "GET, POST" });
    if ((req.url ?? "").length > 2048) return send(414, { error: "uri_too_long", message: "The address is too long." });
    const target = req.url ?? "/";
    const qAt = target.indexOf("?");
    const route = qAt < 0 ? target : target.slice(0, qAt);
    const params = new URLSearchParams(qAt < 0 ? "" : target.slice(qAt + 1));
    if (foreignOrigin(req, origin)) return refuse(403, ORIGIN_REFUSED);
    if (cors.size && typeof origin === "string" && cors.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Max-Age", "600");
    }
    const allowed = { "/v1/libraries": ["GET"], "/v1/corpora": ["GET"], "/v1/search": ["GET", "POST"], "/v1/answer": ["GET", "POST"], "/v1/open": ["GET"], "/v1/status": ["GET"] };
    const entityId = route.startsWith("/v1/entity/") && graphOn() ? route.slice("/v1/entity/".length) : void 0;
    const presenting = !!(allowed[route] ?? (entityId !== void 0 ? ["GET"] : void 0)) && typeof req.headers.authorization === "string" && req.headers.authorization.trim() !== "";
    const a = (presenting ? byAddress : anonymous).hit(addr);
    if (!a.ok) return send(429, { error: "rate_limited", message: "Too many requests from this address." }, { "Retry-After": a.retryAfterSec });
    if (method === "OPTIONS") {
      if (typeof origin === "string" && cors.has(origin)) {
        res.writeHead(204, { "content-length": 0 });
        res.end();
        return;
      }
      return send(403, ORIGIN_REFUSED);
    }
    if (route === "/") {
      if (method !== "GET") return send(405, { error: "method_not_allowed", message: "Use GET." }, { Allow: "GET" });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": Buffer.byteLength(PAGE_HTML), "content-security-policy": PAGE_CSP });
      res.end(PAGE_HTML);
      return;
    }
    if (route === "/health") {
      if (method !== "GET") return send(405, { error: "method_not_allowed", message: "Use GET." }, { Allow: "GET" });
      return send(200, health());
    }
    const methods = allowed[route] ?? (entityId !== void 0 ? ["GET"] : void 0);
    if (!methods) return send(404, NOT_FOUND);
    if (!methods.includes(method)) return send(405, { error: "method_not_allowed", message: `Use ${methods.join(" or ")}.` }, { Allow: methods.join(", ") });
    if (!presenting) return send(401, UNAUTHORIZED, { "WWW-Authenticate": 'Bearer realm="librarian"' });
    if (failed.full(addr)) return send(429, { error: "rate_limited", message: "Too many failed attempts from this address." }, { "Retry-After": Math.ceil(limits.windowMs / 1e3) });
    const m = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(typeof req.headers.authorization === "string" ? req.headers.authorization : "");
    const key = keys.check(m?.[1]);
    if (!key) {
      failed.hit(addr);
      return send(401, UNAUTHORIZED, { "WWW-Authenticate": 'Bearer realm="librarian"' });
    }
    ctx.key = key.id;
    const k = byKey.hit(key.id);
    if (!k.ok) return send(429, { error: "rate_limited", message: "Too many requests for this key." }, { "Retry-After": k.retryAfterSec });
    try {
      if (route === "/v1/libraries" || route === "/v1/corpora") {
        const { lib } = librarianFor(key);
        const list = await lib.list();
        const libraries = list.map((l) => ({ id: l.id, title: l.title, files: l.files, passages: l.chunks, lastIndexed: l.lastIndexed, level: l.level, answer: l.answerLeg.mode, ...l.builtin ? { builtin: true } : {} }));
        return send(200, { libraries, corpora: libraries.map((l) => l.id), default: libraries[0]?.id ?? null });
      }
      if (route === "/v1/status") return send(200, statusOf2(key));
      if (route === "/v1/open") {
        const t = params.get("hit") ?? "";
        const e = TOKEN_RE.test(t) ? tokens.get(key.id, t) : null;
        if (!e || !key.libraries.includes(e.library)) return send(404, NO_HIT);
        return send(200, { library: e.library, rel: e.rel, cite: e.cite, heading: e.heading, ...e.headingPath ? { headingPath: e.headingPath } : {}, start: e.start, end: e.end, ...e.page !== void 0 ? { page: e.page } : {}, ...e.pageEnd !== void 0 ? { pageEnd: e.pageEnd } : {}, ...e.sheet !== void 0 ? { sheet: e.sheet } : {}, ...e.range !== void 0 ? { range: e.range } : {}, hint: e.hint, text: e.text });
      }
      if (entityId !== void 0) {
        if (params.has("exclude")) throw bad("invalid_argument", "This route does not take exclude.");
        let id = "";
        try {
          id = decodeURIComponent(entityId);
        } catch {
          return send(404, NO_ENTITY);
        }
        if (!id || id.length > 300 || /[\u0000-\u001f\u007f]/.test(id)) return send(404, NO_ENTITY);
        const r = await librarianFor(key).lib.entity(id);
        if (!r.entity && !r.matches && !r.withheld) return send(404, NO_ENTITY);
        const { note, ...rest } = r;
        return send(200, forPerson({ ...rest, ...note ? { note: scrub(note, config()) } : {} }));
      }
      let src;
      if (method === "GET") src = { ...Object.fromEntries(params.entries()), ...params.has("exclude") ? { exclude: params.getAll("exclude") } : {} };
      else {
        if (params.has("exclude")) throw bad("invalid_argument", "Send exclude in the JSON body of a POST.");
        const type = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
        if (type !== "application/json") throw new HttpError(415, "unsupported_media_type", "Send the request as application/json.");
        const raw = await readBody(req, limits.bodyBytes);
        let j;
        try {
          j = JSON.parse(raw.toString("utf8"));
        } catch {
          throw bad("invalid_json", "The body is not valid JSON.");
        }
        if (!j || typeof j !== "object" || Array.isArray(j)) throw bad("invalid_json", "The body must be a JSON object.");
        src = j;
      }
      const p = parseParams(src, limits, route === "/v1/answer");
      if (o.logQueries) ctx.query = p.query;
      return send(200, forPerson(await doSearch(key, p, p.answer)));
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: e.code, message: e.message }, e.status === 413 ? { Connection: "close" } : {});
      if (e instanceof LibrarianError && e.code === "unknown_corpus") return send(404, { error: "unknown_library", message: scrub(e.message, config()) });
      if (e instanceof LibrarianError && e.code === "invalid_argument") return send(400, { error: "invalid_argument", message: scrub(e.message, config()) });
      emit(JSON.stringify({ time: new Date(now()).toISOString(), level: "error", route, error: e instanceof LibrarianError ? e.code : e?.name ?? "Error" }));
      return send(500, { error: "internal_error", message: "The request failed on the server." });
    }
  };
  const headersTimeout = Math.min(limits.headersTimeoutMs, limits.requestTimeoutMs);
  const requestTimeout = limits.requestTimeoutMs;
  const server = http.createServer({ connectionsCheckingInterval: Math.max(50, Math.min(1e3, Math.floor(headersTimeout / 2))), headersTimeout, requestTimeout, keepAliveTimeout: limits.keepAliveMs }, (req, res) => {
    const t0 = now();
    const ctx = {};
    let timer;
    res.on("close", () => {
      if (timer) clearTimeout(timer);
      const route = (req.url ?? "").split("?")[0].slice(0, 120);
      emit(JSON.stringify({ time: new Date(t0).toISOString(), key: ctx.key ?? null, method: req.method, route, status: res.statusCode, ms: now() - t0, ...ctx.query !== void 0 ? { query: ctx.query.slice(0, 200) } : {} }));
    });
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        if (!res.headersSent) {
          const t = JSON.stringify({ error: "timeout", message: "The request took too long." });
          res.writeHead(504, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(t), "x-content-type-options": "nosniff", "cache-control": "no-store" });
          res.end(t);
        }
        resolve();
      }, limits.requestTimeoutMs);
      timer.unref();
    });
    void Promise.race([handle(req, res, ctx), timeout]).catch(() => {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json", "x-content-type-options": "nosniff", "cache-control": "no-store" });
        res.end(JSON.stringify({ error: "internal_error", message: "The request failed on the server." }));
      }
    });
  });
  server.maxHeadersCount = 50;
  server.maxConnections = limits.maxConnections;
  return {
    server,
    keys,
    listen: () => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host, port: o.port ?? DEFAULT_PORT }, () => {
        server.off("error", reject);
        const a = server.address();
        resolve({ host: a.address, port: a.port });
      });
    }),
    close: () => new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    })
  };
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"]);
    const tooBig = () => new HttpError(413, "payload_too_large", `The request body must be at most ${limit} bytes.`);
    if (Number.isFinite(declared) && declared > limit) {
      req.resume();
      reject(tooBig());
      return;
    }
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        chunks.length = 0;
        req.removeAllListeners("data");
        req.resume();
        reject(tooBig());
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", () => reject(bad("bad_request", "The request could not be read.")));
  });
}

// src/http/command.ts
var SERVE_HELP = `nexus-librarian serve [--port N] [--host ADDRESS] [--cors-origin ORIGIN] [--log-queries] [--rate N] [--rate-address N] [--timeout SECONDS] [--max-connections N] [--allowed-host NAME] [--dry-run]
nexus-librarian key add <library...> [--label TEXT] [--expires DAYS] [--json]
nexus-librarian key list [--json]
nexus-librarian key revoke <id>

serve   Serves the libraries over HTTP (JSON), with a small search page at /. Plain HTTP only: put a reverse proxy with TLS in front of it for anything but this machine.
  --port N              default ${DEFAULT_PORT}, or $LIBRARIAN_PORT (0 = any free port; the port in use is printed)
  --host ADDRESS        default 127.0.0.1 (this machine only). 0.0.0.0 or another address must be asked for here; it prints a warning and needs at least one key
  --allowed-host NAME   a host name the server answers to besides 127.0.0.1, localhost and [::1] (for a reverse proxy that forwards the public name, e.g. library.example.com); repeat or use a comma for more. Any other Host header is refused (421) while the server is bound to this machine only
  --dry-run             check the options, the key file and the address policy, print what would be served (and the warning, if any), and exit without listening
  --cors-origin ORIGIN  let a web page served from exactly this origin (https://app.example.com) call the API from a browser; repeat or use a comma for more; never *
  --log-queries         put the question text in the access log (default: the log never has it)
  --rate N              requests a minute per key (default ${DEFAULT_LIMITS.ratePerKey});  --rate-address N  per address (default ${DEFAULT_LIMITS.ratePerAddress})
  --timeout SECONDS     answer 504 after this long (default ${DEFAULT_LIMITS.requestTimeoutMs / 1e3}); a request not fully received by then is closed too
  --max-connections N   at most this many connections open at once; one more is closed at once (default ${DEFAULT_LIMITS.maxConnections}). Request headers must arrive within ${DEFAULT_LIMITS.headersTimeoutMs / 1e3} seconds; an idle connection is closed after ${DEFAULT_LIMITS.keepAliveMs / 1e3} seconds.
  Every request except GET / and GET /health needs "Authorization: Bearer <key>". The access log (one JSON line per request: time, key id, method, route, status, ms) goes to stderr.
key     add: makes a key for the named libraries and prints it ONCE (only a salted hash is kept, in ~/.cortex/librarian-keys.json, mode 0600). list: id, label, libraries, created, last used (a day), expiry, status; never the key.
        revoke: the key stops working at once, also in a running server.
Exit codes: 0 ok \xB7 1 error \xB7 2 usage \xB7 3 refused (an unknown library, a non-local address with no key).`;
function hostPolicy(host, activeKeys) {
  if (isLoopbackHost(host)) return { action: "ok" };
  if (activeKeys === 0) return { action: "refuse", message: `Refusing to listen on ${host} with no key: nothing could be read, and the address is reachable from other machines. Make one first: nexus-librarian key add <library...>` };
  return { action: "warn" };
}
var exposureWarning = (hostPort) => `WARNING: listening on ${hostPort} exposes the passages of every library a key can read to every machine that can reach this address, over plain HTTP: keys and passages cross the network unencrypted, and anyone who can reach the port can try keys. Put a reverse proxy with TLS in front of it, or use --host 127.0.0.1.`;
function looseKeyFileMode(file) {
  try {
    const m = fs2.statSync(file).mode & 511;
    return m & 63 ? m : null;
  } catch {
    return null;
  }
}
var modeText = (m) => "0" + m.toString(8);
var looseWarning = (file, m) => `WARNING: the key file ${file} can be read by other users (mode ${modeText(m)}). Run: chmod 600 ${file}`;
var fail = (code, msg) => {
  console.error(`nexus-librarian: ${msg}`);
  return code;
};
async function runHttpCommand(args, env = process.env) {
  const cmd = args[0];
  const rest = args.slice(1);
  const has = (n) => rest.includes(n);
  const values = (n) => rest.flatMap((a, i) => a === n && rest[i + 1] !== void 0 ? [rest[i + 1]] : []);
  const one = (n) => values(n).at(-1);
  const VALUE = ["--port", "--host", "--cors-origin", "--rate", "--rate-address", "--timeout", "--max-connections", "--allowed-host", "--label", "--expires"];
  const positional = rest.filter((a, i) => !a.startsWith("-") && !VALUE.includes(rest[i - 1] ?? ""));
  const keysFile = keysFilePath(env);
  const int = (n, min, max) => {
    const v = one(n);
    if (v === void 0) return void 0;
    return /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max ? Number(v) : "bad";
  };
  if (has("--help") || has("-h") || cmd === "key" && !positional.length && !rest.length) {
    console.log(SERVE_HELP);
    return 0;
  }
  if (cmd === "key") {
    const sub = positional[0];
    const json = has("--json");
    const loose = looseKeyFileMode(keysFile);
    const afterKey = () => {
      const now = looseKeyFileMode(keysFile);
      if (now !== null) console.error(looseWarning(keysFile, now));
      else if (loose !== null) console.error(`The key file ${keysFile} could be read by other users (mode ${modeText(loose)}); it is now mode 0600.`);
    };
    try {
      if (sub === "add") {
        const libs = positional.slice(1);
        if (!libs.length) return fail(2, "key add needs at least one library id: nexus-librarian key add <library...> [--label TEXT] [--expires DAYS]");
        const known = loadConfig(env).corpora.map((c) => c.id);
        const unknown = libs.filter((l) => !known.includes(l));
        if (unknown.length) return fail(3, `No library ${unknown.map((u) => `"${u}"`).join(", ")}. Known: ${known.length ? known.join(", ") : "(none: add a folder first with nexus-librarian add <folder>)"}.`);
        const days = int("--expires", 1, 3650);
        if (days === "bad") return fail(2, "--expires needs a whole number of days (1 to 3650).");
        const made = addKey(keysFile, { libraries: libs, ...one("--label") !== void 0 ? { label: one("--label") } : {}, ...days !== void 0 ? { expiresDays: days } : {} });
        if (json) console.log(JSON.stringify({ key: made.key, ...made.record }, null, 2));
        else console.log(`API key (shown once; only a salted hash is kept):

  ${made.key}

id ${made.record.id}   libraries: ${made.record.libraries.join(", ")}${made.record.label ? `   label: ${made.record.label}` : ""}   expires: ${made.record.expires ?? "never"}
Send it as:  Authorization: Bearer <key>.  Revoke it with:  nexus-librarian key revoke ${made.record.id}`);
        afterKey();
        return 0;
      }
      if (sub === "list") {
        const rows = listKeys(keysFile);
        if (json) console.log(JSON.stringify(rows, null, 2));
        else if (!rows.length) console.log("No keys yet. Make one: nexus-librarian key add <library...>");
        else for (const r of rows) console.log(`${r.id}  ${r.status.padEnd(7)}  libraries: ${r.libraries.join(", ")}  label: ${r.label || "-"}  created ${r.created.slice(0, 10)}  last used ${r.lastUsed ?? "never"}  expires ${r.expires ? r.expires.slice(0, 10) : "never"}${r.revoked ? `  revoked ${r.revoked.slice(0, 10)}` : ""}`);
        afterKey();
        return 0;
      }
      if (sub === "revoke") {
        const id = positional[1];
        if (!id) return fail(2, "key revoke needs the id that `key list` shows.");
        if (!revokeKey(keysFile, id)) {
          afterKey();
          return fail(3, `No key "${id}". See: nexus-librarian key list`);
        }
        console.log(`Key ${id} is revoked.`);
        afterKey();
        return 0;
      }
    } catch (e) {
      return fail(1, e.message);
    }
    return fail(2, "usage: nexus-librarian key add <library...> [--label TEXT] [--expires DAYS] | key list | key revoke <id>   (nexus-librarian key --help)");
  }
  const port = int("--port", 0, 65535) ?? (env.LIBRARIAN_PORT !== void 0 && env.LIBRARIAN_PORT !== "" ? /^\d+$/.test(env.LIBRARIAN_PORT) && Number(env.LIBRARIAN_PORT) <= 65535 ? Number(env.LIBRARIAN_PORT) : "bad" : DEFAULT_PORT);
  if (port === "bad") return fail(2, "--port (or $LIBRARIAN_PORT) must be a port number, 0 to 65535.");
  const rate = int("--rate", 1, 1e5);
  const rateAddr = int("--rate-address", 1, 1e5);
  const timeout = int("--timeout", 1, 600);
  const maxConn = int("--max-connections", 1, 1e5);
  if (rate === "bad" || rateAddr === "bad" || timeout === "bad" || maxConn === "bad") return fail(2, "--rate and --rate-address need a whole number of requests a minute; --timeout a whole number of seconds (1 to 600); --max-connections a whole number (1 to 100000).");
  const host = one("--host") ?? "127.0.0.1";
  let origins;
  try {
    origins = values("--cors-origin").flatMap((v) => v.split(",")).filter((v) => v.trim()).map(parseCorsOrigin);
  } catch (e) {
    return fail(2, e.message);
  }
  let allowedHosts;
  try {
    allowedHosts = values("--allowed-host").flatMap((v) => v.split(",")).filter((v) => v.trim()).map(parseAllowedHost);
  } catch (e) {
    return fail(2, e.message);
  }
  const active = new KeyStore(keysFile).activeCount();
  const policy = hostPolicy(host, active);
  if (policy.action === "refuse") return fail(3, policy.message);
  const looseNow = looseKeyFileMode(keysFile);
  if (looseNow !== null) console.error(looseWarning(keysFile, looseNow));
  if (has("--dry-run")) {
    if (policy.action === "warn") console.error(exposureWarning(`${host}:${port}`));
    console.log(`nexus-librarian would serve http://${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}  (${active} active key${active === 1 ? "" : "s"}; dry run: nothing is listening)`);
    return 0;
  }
  const s = createHttpServer({ host, port, env, keysFile, corsOrigins: origins, allowedHosts, ...has("--log-queries") ? { logQueries: true } : {}, limits: { ...rate !== void 0 ? { ratePerKey: rate } : {}, ...rateAddr !== void 0 ? { ratePerAddress: rateAddr } : {}, ...timeout !== void 0 ? { requestTimeoutMs: timeout * 1e3 } : {}, ...maxConn !== void 0 ? { maxConnections: maxConn } : {} } });
  let stop = () => void 0;
  const stopped = new Promise((resolve) => {
    stop = resolve;
  });
  let stopping = false;
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    void s.close().then(() => closeLocalEmbedders()).catch(() => void 0).then(() => stop(0));
  });
  let where;
  try {
    where = await s.listen();
  } catch (e) {
    return fail(1, `cannot listen on ${host}:${port}: ${e.code ?? e.message}`);
  }
  if (policy.action === "warn") console.error(exposureWarning(`${where.host}:${where.port}`));
  console.log(`nexus-librarian serving http://${where.host.includes(":") ? `[${where.host}]` : where.host}:${where.port}  (${active} active key${active === 1 ? "" : "s"}${active === 0 ? ": make one with nexus-librarian key add <library...>" : ""}; page at /, health at /health; Ctrl+C to stop)`);
  return stopped;
}
export {
  SERVE_HELP,
  exposureWarning,
  hostPolicy,
  looseKeyFileMode,
  runHttpCommand
};
//# sourceMappingURL=command-TKF6W5MV.js.map
