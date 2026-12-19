// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The search page of `nexus-librarian serve` (`GET /`): ONE self-contained HTML document. No external script, style, font or image; one inline <style> and one inline <script>, each allowed by its sha-256 in the Content-Security-Policy,
 *  `connect-src 'self'` (the page can talk only to the server it came from), no `unsafe-inline`, no `eval`. A page cannot keep a secret, so it asks for a key, holds it in a variable (never in storage, never in a URL) and sends it as
 *  `Authorization: Bearer`. Everything that comes from a document or from the server is put in the page with `textContent`, never as HTML. */
import crypto from 'node:crypto';

const STYLE = `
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

const SCRIPT = `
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

const BODY = `<main>
<h1>Library search</h1>
<p class="sub">Search the libraries your key can read. The key stays in this page's memory only: reload and it is gone.</p>
<form id="keyform" autocomplete="off"><input id="key" type="password" placeholder="API key (nlk_...)" aria-label="API key" autocomplete="off"><button type="submit">Use key</button></form>
<form id="search" hidden><input id="q" type="search" placeholder="Ask a question or type a few words" aria-label="Question" maxlength="500" autocomplete="off"><select id="library" aria-label="Library"></select>
<label><input id="explain" type="checkbox"> Explain (cited answer)</label><button type="submit">Search</button></form>
<p id="msg" class="msg" role="status"></p>
<div id="out"></div>
</main>`;

const sha = (s: string): string => `'sha256-${crypto.createHash('sha256').update(s, 'utf8').digest('base64')}'`;

/** The Content-Security-Policy of the page: nothing is allowed except its own inline style and script (by hash), requests to the same origin, and nothing may frame it or change its base. */
export const PAGE_CSP = `default-src 'none'; script-src ${sha(SCRIPT)}; style-src ${sha(STYLE)}; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
export const PAGE_HTML = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Library search</title>\n<style>${STYLE}</style></head>\n<body>${BODY}\n<script>${SCRIPT}</script></body></html>\n`;
/** the exact text of the inline script, so a test can check that the policy allows precisely this */
export const PAGE_SCRIPT = SCRIPT;
