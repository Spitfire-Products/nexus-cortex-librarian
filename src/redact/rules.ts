// COPIED from packages/redact/src/rules.ts by scripts/sync-redact.mjs: do not edit here
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and NOTICE.
/** The pattern rules of `nexus.redact.rules/1`, profile `content`. Every rule is a shape with a prefix, a length, a checksum or a label in front of it: none of them masks "any long run" of characters,
 *  so part numbers, drawing numbers, digests, torques and limits pass. No rule finds a person's name. No model call decides anything. */
import type { DataClass } from './types.js';

export const RULES_VERSION = 'nexus.redact.rules/1';

export interface Span { class: DataClass; kind: string; rule: string; start: number; end: number }

/** NOTHING IS BUILT OR COMPILED UNTIL A TEXT IS SCANNED: a program that only starts (`--version`, `status`) pays nothing for these rules. Each is made on first use and kept. */
const lazy = <T>(make: () => T): (() => T) => { let v: T | undefined; return () => (v ??= make()); };
let globals: WeakMap<RegExp, RegExp> | undefined;
const each = (re: RegExp, text: string, fn: (m: RegExpExecArray) => void): void => {
  let r = (globals ??= new WeakMap()).get(re);
  if (!r) { r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'); globals.set(re, r); }
  for (let at = 0; ;) { r.lastIndex = at; const m = r.exec(text); if (!m) return; at = r.lastIndex + (m[0].length === 0 ? 1 : 0); fn(m); }   // (the place is kept here: a callback may use the same pattern)
};
/** The span of capture group 1 (the groups are placed so the value is the END of the match unless `tail` says how much follows it). */
const groupSpan = (m: RegExpExecArray, group = 1, tail = 0): [number, number] => { const v = m[group]!; const end = m.index + m[0].length - tail; return [end - v.length, end]; };

// ---- secrets with a shape -------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Provider and platform key shapes: a fixed prefix plus a length. */
const keyShapes = lazy((): ReadonlyArray<[string, RegExp]> => [
  ['api-key', /(?<![A-Za-z0-9_-])sk-(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}/],
  ['api-key', /(?<![A-Za-z0-9_])(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/],
  ['token', /(?<![A-Za-z0-9_])gh[pousr]_[A-Za-z0-9]{20,}/],
  ['token', /(?<![A-Za-z0-9_])github_pat_[A-Za-z0-9_]{20,}/],
  ['token', /(?<![A-Za-z0-9_])hf_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{20,}/],
  ['api-key', /(?<![A-Za-z0-9_])AIza[A-Za-z0-9_-]{30,}/],
  ['api-key', /(?<![A-Za-z0-9_])AQ\.[A-Za-z0-9_-]{30,}/],
  ['api-key', /(?<![A-Za-z0-9_-])xai-[A-Za-z0-9]{20,}/],
  ['api-key', /(?<![A-Za-z0-9_-])gsk_[A-Za-z0-9]{20,}/],
  ['token', /(?<![A-Za-z0-9_])narjob_[A-Fa-f0-9]{24,}/],
  ['token', /(?<![A-Za-z0-9_])(?:nar|ncx|ncsb|nrl|nb)_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{16,}/],
  ['token', /(?<![A-Za-z0-9_-])xox[abposr]-(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{10,}/],
  ['access-key', /(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])/],
  ['token', /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{10,}/],
  ['token', /(?<![A-Za-z0-9_])npm_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}/],
  ['webhook', /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]{6,40}\/[A-Za-z0-9]{6,40}\/[A-Za-z0-9]{16,}/],
  ['access-key', /(?<![A-Za-z0-9_])AccountKey=[A-Za-z0-9+/]{40,}={0,2}/],
  ['token', /(?<![A-Za-z0-9_])whsec_[A-Za-z0-9]{24,}/],
  ['api-key', /(?<![A-Za-z0-9_.-])SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{30,}/],
  ['token', /(?<![A-Za-z0-9_-])glpat-[A-Za-z0-9_-]{20,}/],
  ['token', /(?<![A-Za-z0-9_.-])ya29\.[A-Za-z0-9_-]{30,}/],
  ['token', /(?<![A-Za-z0-9_])shp(?:at|ss|ca|pa)_[A-Fa-f0-9]{32,}/],
  ['api-key', /(?<![A-Za-z0-9])SK[0-9a-f]{32}(?![A-Za-z0-9])/],
  ['token', /(?<![A-Za-z0-9_-])[MNO][A-Za-z0-9_-]{23,27}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,40}/],
  ['token', /(?<![A-Za-z0-9_])\d{8,10}:AA[A-Za-z0-9_-]{32,35}(?![A-Za-z0-9_-])/],
  ['token', /(?<![A-Za-z0-9_-])pypi-[A-Za-z0-9_-]{50,}/],
  ['token', /(?<![A-Za-z0-9_])dop_v1_[a-f0-9]{64}/],
  ['token', /(?<![A-Za-z0-9_])r8_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}/],
  ['api-key', /(?<![A-Za-z0-9_-])pplx-(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{30,}/],
  ['private-key', /(?<![A-Za-z0-9_-])AGE-SECRET-KEY-1[A-Z0-9]{50,}/],
  ['api-key', /(?<![A-Za-z0-9_-])key-[a-f0-9]{32}(?![A-Za-z0-9])/],
  ['webhook', /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{6,25}\/[A-Za-z0-9_-]{30,}/],
  ['webhook', /https:\/\/[a-z0-9.-]{1,60}\.webhook\.office\.com\/webhookb2\/[A-Za-z0-9@/-]{30,}/],
]);
/** A signature in an address (Azure SAS): the value of `sig=` beside the other parts of such an address. */
const SAS_SIG = /[?&](?:sv|se|sp|sr)=[^\s"'<>]{1,300}?&sig=([A-Za-z0-9%+/=]{30,200})/;
/** Text that stands for a key in a document about keys: cut off with dots, a blank to fill in, a run of x, the word example. */
const PLACEHOLDER_KEY = /…|\.\.\.|<|«|xxxx|example/i;
/** The same for a value after a label (the word "example" alone may be part of a real password). */
const PLACEHOLDER_VALUE = /…|\.\.\.$|«|»|xxxx|^x{3,}$/i;
/** The NAME of an environment variable or a setting, not what it holds. */
const VARIABLE_NAME = /^`?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+`?$/;
function shapedKeys(text: string, out: Span[]): void {
  for (const [kind, re] of keyShapes()) each(re, text, (m) => {
    const end = m.index + m[0].length;
    if (PLACEHOLDER_KEY.test(m[0]) || /^(?:…|\.\.\.|<|«)/.test(text.slice(end, end + 3))) return;
    const lead = m[0].startsWith('AccountKey=') ? 'AccountKey='.length : 0;
    out.push({ class: 'secret', kind, rule: 'secret.key-shape', start: m.index + lead, end });
  });
}

// ---- private keys and key material ------------------------------------------------------------------------------------------------------------------------------------------------------------

const KEY_MARK = /-----(BEGIN|END) [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;
const B64_TOKEN = /^[A-Za-z0-9+/]+={0,2}$/;
const PEM_HEADER = /^(?:Proc-Type|DEK-Info|Version|Comment|MessageID|Charset):/;
/** Is this line (or piece of a line) only key body: one base64 token, or several long ones? An empty line counts. */
function keyBodyLine(line: string): boolean {
  const t = line.trim(); if (!t || PEM_HEADER.test(t)) return true;
  const tokens = t.split(/(?:[ \t]|\\[rn])+/).filter(Boolean);
  return tokens.every((x) => B64_TOKEN.test(x) && (tokens.length === 1 || x.length >= 16));
}
/** After a BEGIN line with no END: the end of the key body that follows it (the BEGIN line's own rest, then every line that is only base64). */
function bodyAfter(text: string, from: number): number {
  // (the rest of the BEGIN line is walked token by token, never looked for as a whole: a text may be one very long line)
  const same = /(?:\\[rn]|[A-Za-z0-9+/=]{16,}|[A-Za-z0-9+/=]+(?=\\[rn]|\r?\n|$)|[ \t\r])*/y; same.lastIndex = from; same.exec(text);
  let end = same.lastIndex;
  if (end < text.length && text[end] !== '\n') return end;
  for (let at = end + 1; at <= text.length;) {
    const nl = text.indexOf('\n', at); const stop = nl < 0 ? text.length : nl; const line = text.slice(at, stop);
    if (!keyBodyLine(line)) break;
    if (line.trim()) end = stop;
    at = stop + 1;
  }
  return end;
}
/** Before an END line with no BEGIN: the start of the key body in front of it, looked for no further back than `floor`. */
function bodyBefore(text: string, at: number, floor: number): number {
  const seg = text.slice(floor, at); let start = seg.length; let to = seg.length; let first = true;
  for (;;) {
    const nl = to > 0 ? seg.lastIndexOf('\n', to - 1) : -1; const line = seg.slice(nl + 1, to);
    if (keyBodyLine(line)) { if (line.trim() || first) start = nl + 1; }
    else {
      if (first) { let i = line.length; while (i > 0 && /[A-Za-z0-9+/=\\]/.test(line[i - 1]!)) i--; if (line.length - i >= 16) start = nl + 1 + i; }
      break;
    }
    if (nl < 0) break; to = nl; first = false;
  }
  return floor + start;
}
/** Private key blocks. ONE pass finds the marker lines (no pattern looks from a BEGIN for its END), so a text full of markers costs what its length costs. BEGIN ... END is masked whole; a BEGIN with no END masks the
 *  key body after it, an END with no BEGIN the key body before it (a passage cut in the middle of a key). */
function privateKeys(text: string, out: Span[]): void {
  const marks: Array<{ begin: boolean; start: number; end: number }> = [];
  each(KEY_MARK, text, (m) => marks.push({ begin: m[1] === 'BEGIN', start: m.index, end: m.index + m[0].length }));
  const nextEnd = new Array<number>(marks.length); for (let i = marks.length - 1, n = -1; i >= 0; i--) { if (!marks[i]!.begin) n = i; nextEnd[i] = n; }
  let done = 0;
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i]!; if (m.start < done) continue;
    let start = m.start; let stop: number;
    if (m.begin) stop = nextEnd[i]! >= 0 ? marks[nextEnd[i]!]!.end : bodyAfter(text, m.end);
    else { start = bodyBefore(text, m.start, done); stop = m.end; }
    out.push({ class: 'secret', kind: 'private-key', rule: 'secret.private-key', start, end: stop }); done = stop;
  }
}

/** A line of key body without its frame: base64 characters only, 32 to 120 of them, or one line of 200 and more (a long key is cut into passages, and the middle pieces hold no BEGIN and no END). The mark in front of a
 *  quoted, bulleted or numbered line is not part of it, nor are the quotes and `+` of a string written in pieces, and in a table the piece is one cell. Digests written in hex are not taken. */
const MATERIAL = /^[A-Za-z0-9+/]{32,120}={0,2}$/;
const LONG_MATERIAL = /^[A-Za-z0-9+/]{200,}={0,2}$/;
const HEX_ONLY = /^(?:[0-9a-f]+|[0-9A-F]+)={0,2}$/;
const LINE_MARK = /^(?:(?:>|[-*+]|\d{1,4}[.):])[ \t]+|>)+/;
const QUOTED_PIECE = /^[^"'|]{0,40}["']([A-Za-z0-9+/]{16,}={0,2})(?:\\[rn])?["'][ \t]*[+.,;)\\]{0,4}$/;
/** A shorter piece right next to such a run (the last line of a key, a line a passage border cut). */
const fragment = (t: string): boolean => t.length >= 4 && t.length <= 120 && B64_TOKEN.test(t) && (/[0-9+/=]/.test(t) || /[a-z][A-Z]/.test(t));
/** Key bytes look random: upper case, lower case and digits all take a fair share. Paths and long names do not. */
function random64(t: string): boolean {
  let lower = 0; let upper = 0; let digit = 0;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if (c >= 97 && c <= 122) lower++; else if (c >= 65 && c <= 90) upper++; else if (c >= 48 && c <= 57) digit++; }
  return lower >= t.length * 0.15 && upper >= t.length * 0.15 && digit >= t.length * 0.05;
}
function keyMaterial(text: string, out: Span[]): void {
  if (text.length < 96) return;
  /** the piece of each line that could be key body: its text, its place, and whether it is the whole line */
  const lines: Array<{ t: string; start: number; end: number; whole: boolean }> = [];
  for (let at = 0; at <= text.length;) {
    const nl = text.indexOf('\n', at); const stop = nl < 0 ? text.length : nl; const raw = text.slice(at, stop); const trimmed = raw.trim();
    if (trimmed) {   // (blank lines may stand inside a run)
      const first = at + (raw.length - raw.trimStart().length); let t = trimmed; let from = 0; let whole = true;
      if (t.startsWith('|')) { const cell = cellsOfLine(raw).find((c) => MATERIAL.test(c.text) && !HEX_ONLY.test(c.text)); if (cell) { lines.push({ t: cell.text, start: at + cell.start, end: at + cell.end, whole: false }); at = stop + 1; continue; } }
      const mark = LINE_MARK.exec(t); if (mark) { from = mark[0].length; t = t.slice(from); whole = false; }
      const q = t.length <= 400 ? QUOTED_PIECE.exec(t) : null; if (q) { from += t.indexOf(q[1]!); t = q[1]!; whole = false; }
      lines.push({ t, start: first + from, end: first + from + t.length, whole });
    }
    at = stop + 1;
  }
  const is = (i: number): boolean => MATERIAL.test(lines[i]!.t) && !HEX_ONLY.test(lines[i]!.t);
  const push = (start: number, end: number): void => { out.push({ class: 'secret', kind: 'key-material', rule: 'secret.key-material', start, end }); };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (l.t.length >= 200 && LONG_MATERIAL.test(l.t) && !HEX_ONLY.test(l.t) && random64(l.t)) { push(l.start, l.end); continue; }
    if (!is(i)) continue;
    let j = i; while (j + 1 < lines.length && is(j + 1)) j++;
    if (j - i >= 2 && random64(lines.slice(i, j + 1).map((x) => x.t).join(''))) {
      const a = i > 0 && fragment(lines[i - 1]!.t) ? i - 1 : i; const b = j + 1 < lines.length && fragment(lines[j + 1]!.t) ? j + 1 : j;
      let whole = true; for (let k = a; k <= b; k++) whole &&= lines[k]!.whole;
      if (whole) push(lines[a]!.start, lines[b]!.end); else for (let k = a; k <= b; k++) push(lines[k]!.start, lines[k]!.end);
    }
    i = j;
  }
}

/** `scheme://user:password@host`: the password. */
const URL_PASSWORD = /\b[a-z][a-z0-9+.-]{1,30}:\/\/[^\s/:@'"<>]*:([^\s/@'"<>]{1,200})@/i;
/** `Authorization: Bearer x`, `X-Api-Key: x`, and a bare `Bearer x` whose value has a digit. */
const AUTH_HEADER = /\b(?:proxy-)?authorization["']?\s*[:=]\s*["']?(?:(?:bearer|basic|token|apikey)\s+)?((?=[A-Za-z0-9._~+/=-]*[0-9=+/])[A-Za-z0-9._~+/=-]{8,})/i;
const KEY_HEADER = /\bx-(?:api-key|goog-api-key|auth-token)["']?\s*[:=]\s*["']?((?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]{8,})/i;
/** `Authorization: Basic x`: whatever stands there, in any alphabet. */
const BASIC_HEADER = /\b(?:proxy-)?authorization["']?\s*[:=]\s*["']?basic[ \t]{1,4}([^\s"'<>…]{8,400})/i;
const BEARER = /\bbearer\s+((?=[A-Za-z0-9._~+/=-]*\d)(?=[A-Za-z0-9._~+/=-]*[A-Za-z])[A-Za-z0-9._~+/=-]{16,})/i;

/** A BARE TOKEN DIRECTLY AFTER ITS WORD, only space between (`token aB3d...`, 32 or more letters and digits): masked as `token: aB3d...` is. The bare word `key` is not one of the words (a sort key, a primary key and a
 *  foreign key are followed by long identifiers): `key` counts only as `api key`, `access key`, `secret key`, `private key` or `license key`. */
const BARE_AFTER_WORD = /(?<![A-Za-z0-9])(token|bearer|secret|(?:api|access|secret|private|licen[cs]e)[ _-]?key)[ \t]{1,40}([A-Za-z0-9+/=_-]{32,})(?![A-Za-z0-9+/=_-])/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function bareTokens(text: string, out: Span[]): void {
  each(BARE_AFTER_WORD, text, (m) => {
    const word = m[1]!.toLowerCase(); const v = m[2]!; const end = m.index + m[0].length; const start = end - v.length;
    if (!/[A-Za-z]/.test(v) || !/\d/.test(v) || /^[/-]/.test(v) || PLACEHOLDER_KEY.test(v) || VARIABLE_NAME.test(v) || /^\.[a-z]{1,5}(?![A-Za-z0-9])/.test(text.slice(end, end + 7))) return;   // (a path, an option, a file name)
    // (words joined by - or _ are a name, not a token: one run of 20 is asked for; a UUID is taken whole)
    if (!UUID.test(v) && !v.split(/[-_]/).some((piece) => piece.length >= 20)) return;
    out.push({ class: 'secret', kind: /token|bearer/.test(word) ? 'token' : 'api-key', rule: 'secret.labelled', start, end });
  });
}

// ---- secrets with a label -------------------------------------------------------------------------------------------------------------------------------------------------------------------
// TWO TIERS. SURE (rule `secret.labelled`): the label's head word can only mean a secret; masked for every reader. CODE (rules `secret.code`, and `secret.listed` for a value that only stands within a label's reach): a short code under an access label ("alarm code 414" may be a fault
// number, "the alarm code is 4412" opens a door, and no pattern can tell): masked for a model, an agent and a network caller, shown to a person at a terminal (policy.ts).

/** Words that follow a label in a sentence about a secret; none of them is one. */
const prose = lazy(() => new Set(('to the a an is are and or of for in on by at with from as if it this that your you be been being not no can will must may should has have had when which who see ' +
  'required needed protected protection used set changed entered requested correct incorrect wrong lost forgotten displayed shown enabled disabled contact ask refer obtain request provided available ' +
  'kept stored issued held given sent listed found located managed reset updated rotated same unique their our his her its none na tbd blank leave empty unknown different confidential secret ' +
  'sensitive private never always only also then than so but per via using use uses should would could might do does did done any all each every other another new old current previous ' +
  'there here where what how why yes optional mandatory default custom strong weak long short valid invalid expired active inactive').split(/\s+/)));
/** A plain word that ends like a description ("case-sensitive", "expiring") is not taken for a password written after "is". */
const DESCRIBING = /(?:ed|ing|able|ible|al|ive|ous|ly|ent|ant|ful|less|ic|ary|tion|ment)$/i;
/** A sentence that starts with one of these tells what to do with a passphrase; it is not the passphrase. */
const INSTRUCTION = /^(?:see|ask|rotate|change|use|enter|set|keep|contact|store|request|never|do|choose|create|update|reset|write|replace|type)$/i;

/** The HEAD WORDS of a secret label. Any words may stand before one ("Admin password", "adminPassword", "PGPASSWORD", "db_password"); nothing but a qualifier may stand between it and its value. */
const SURE_HEAD = /(pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot[ _-]de[ _-]passe|(?<![A-Za-z])clave|(?:master|licen[cs]e|encryption|recovery|signing)[ _-]?keys?|access[ _-]key(?![ _-]?code)|api[ _-]?keys?|private[ _-]?key|secret[ _-]?(?:access[ _-]?)?key|(?:network|wi-?fi|wpa2?|wlan)[ _-]key|secret|(?:(?:access|auth|refresh|bearer)[ _-]?)?token|credentials?)(?![a-z])/i;
const ACCESS_WORD = String.raw`(?:access|door|gate|alarm|lock|safe|key[ -]?pad|entry|security|wi-?fi|panel|vault|padlock|key[ -]?safe|lockbox|unlock|override|admin|engineer|supervisor)`;
const codeHead = lazy(() => new RegExp(String.raw`(?<![A-Za-z])(?:${ACCESS_WORD}(?:[ _-]|[ \t]{0,3}[-–—][ \t]{0,3})(?:key[ -]?code|code|combination|combo|pin)s?|key-?codes?|(?:code|combination|pin)[ \t]+(?:for|to|of)[ \t]+(?:the[ \t]+)?(?:[a-z]+[ \t]+){0,2}?${ACCESS_WORD}(?:[ \t]+(?:panel|keypad|box|door|gate|room|store|system)(?![a-z]))?(?:[ \t]+[A-Za-z0-9]{1,2}(?=[ \t]{0,3}[:=]))?)(?![a-z])`, 'i'));
const PASS_CODE = /(?<![A-Za-z])pass[ -]?codes?(?![a-z])/i;
/** A PIN needs `:`, `=` or `is`: "PIN 104" is a connector pin, and a lower-case "pin is 100 mm" is a part. */
const PIN_HEAD = /(?<![A-Za-z])(?:PIN(?:[ -](?:code|number))?|[Pp]in[ -](?:code|number))(?![A-Za-z])/;
/** "Pin:", "Gate pin:", "Combination:" and an access word as the whole label ("Door: 4412"): only with `:` or `=`. */
const COLON_CODE = /(?<![A-Za-z])(?:[Pp]in|[Cc]ombination(?:[ -]lock)?|(?:[Dd]oor|[Gg]ate|[Aa]larm|[Ss]afe|[Kk]ey[ -]?pad|[Ll]ockbox|DOOR|GATE|ALARM|SAFE))(?=["'”*_\x60]{0,3}[ \t]{0,4}[:=])/;
/** The code BEFORE its label: "4412 is the gate code". */
const codeFirst = lazy(() => new RegExp(String.raw`(?<![\d.,A-Za-z-])(\d{3,10}[#*]?)[ \t]{1,3}(?:is|was)[ \t]{1,3}(?:the|our|your)[ \t]{1,3}(?:new[ \t]{1,3})?${ACCESS_WORD}[ _-](?:code|combination|pin)(?![a-z])`, 'i'));
/** "Xy7#.. is the password": only a value that cannot be an ordinary word. */
const VALUE_FIRST = /(?<![^\s:])([^\s|,;"'\x60]{6,100})[ \t]{1,3}(?:is|was)[ \t]{1,3}(?:the|our|your)[ \t]{1,3}(?:[a-z]{2,12}[ \t]{1,3})?(?:password|passcode|passphrase)(?![a-z])/i;

/** What may close a label: quotes and markdown marks, a `(...)`, an alternative after `/`. */
const CLOSE = String.raw`["'”’*_\x60\]]{0,3}[ \t]{0,4}(?:\([^)\n]{0,40}\)[ \t]{0,4}|\[[^\]\n]{0,30}\][ \t]{0,4})?(?:\/[ \t]{0,2}(?:PIN|user(?:name)?|login|key|pass[ -]?code|password)(?![A-Za-z])[ \t]{0,4})?`;
/** "for the HMI", "to the north store", "for user admin": only with a separator after it. */
const QUALIFIER = String.raw`(?:[ \t]{0,4}(?<=[ \t])(?:used[ \t]{1,4})?(?:for|to|of|on|at|in)[ \t]{1,4}[^:=\n|.;!?]{1,60}?|,[ \t]{0,4}(?:the[ \t]{1,4})?(?:admin|user|root|operator|service|default|guest)(?:[ \t]{1,4}(?:account|user|login|panel))?)?`;
const SEPARATOR = String.raw`(\bis\b(?:[ \t]{1,4}now\b)?(?:[ \t]{0,4}:)?|(?:(?:has|have)[ \t]+been[ \t]+|was[ \t]+|will[ \t]+be[ \t]+)?(?:set|changed|reset|updated)[ \t]+to(?![A-Za-z])(?:[ \t]{0,4}:)?|was(?![A-Za-z])|would[ \t]{1,4}be(?![A-Za-z])|(?:\.[ \t]?){2,}[ \t]{0,4}:?|:=|=>|->|→|:|=|;|(?<=[ \t])[-–—](?=[ \t\r\n]|$))`;
const tail = lazy(() => new RegExp(CLOSE + String.raw`(?:${QUALIFIER}["'”’*_\x60]{0,3}[ \t]{0,4}${SEPARATOR})?[ \t]{0,8}(?:\*{1,2}[ \t]{0,4})?`, 'iy'));

/** Where the value of a label stands: after the separator, or (when the label ENDS its line) at the start of the next line that holds anything. */
function afterLabel(text: string, headEnd: number): { at: number; separator: string; nextLine: boolean } {
  const re = tail(); re.lastIndex = headEnd; const m = re.exec(text);
  const at = m ? re.lastIndex : headEnd; const raw = (m?.[1] ?? '').toLowerCase();
  const separator = !raw ? '' : /^(?:is|has|have|was|will|would|set|changed|reset|updated)/.test(raw) ? 'is' : raw;
  if (separator) {
    const rest = /[ \t*_]{0,8}\r?\n(?:[ \t]{0,40}\r?\n){0,4}[ \t]{0,12}(?:(?:[-*+]|>|\d{1,3}[.)])[ \t]{1,4})?(?:\*{1,2})?(?:(?:value|current|password|pw)[ \t]{0,4}[:=][ \t]{0,4})?/iy; rest.lastIndex = at; const n = rest.exec(text);
    if (n && !/^[#|]/.test(text.slice(rest.lastIndex, rest.lastIndex + 1))) return { at: rest.lastIndex, separator, nextLine: true };
  }
  return { at, separator, nextLine: false };
}

const strongShape = (v: string): boolean => /\d/.test(v) || /[!@#$%^&*+=?~<>{}[\]\\]/.test(v) || /[a-z][A-Z]/.test(v);
const BLANK = /^(?:\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):|\$\(|<[^>\n]{0,60}>|\{\{[^}\n]{0,60}\}\}|\$\{[^}\n]{0,60}\}|\$[A-Z_][A-Z0-9_]{2,}\b)/;   // already masked, a blank to fill in, or the name of a variable

/** Program text and templates, not a value: a call or an index (`req.headers[...]`, `read(`), or a part to fill in (`turn:<n>`). */
const CODE_TEXT = /^[A-Za-z_$][\w$]*(?:\.[\w$]+)*[([]|<[A-Za-z_-]{1,30}>/;
/** The value after a sure label, or null when what follows is prose. Returns [start, end] in `text`. */
function sureValue(text: string, at: number, separator: string, head: string, nextLine: boolean): [number, number] | null {
  const rest = text.slice(at, at + 300);
  if (BLANK.test(rest)) return null;
  const quoted = /^(["'“‘\x60])([^"'“”‘’\x60\n]{3,120})(["'”’\x60])/.exec(rest);
  const needsShape = /(?:key|secret|token|credentials?|clave)s?$/i.test(head);   // a key or token always has a digit or a symbol: "API key: rotation" is a heading
  if (quoted) { const v = quoted[2]!; return prose().has(v.toLowerCase()) || PLACEHOLDER_VALUE.test(v) || BLANK.test(v) || VARIABLE_NAME.test(v) || (needsShape && !strongShape(v)) ? null : [at + 1, at + 1 + v.length]; }
  const m = /^[^\s|,;]{1,200}/.exec(rest); if (!m) return null;
  const token = m[0].replace(/[.:)\]"'”’\x60*]+$/, ''); if (token.length < 3) return null;
  if (/^[*•·_x.\-–]+$/i.test(token) || PLACEHOLDER_VALUE.test(m[0]) || CODE_TEXT.test(token) || VARIABLE_NAME.test(token)) return null;
  const bare = token.toLowerCase();
  const after = rest.slice(token.length); const endsHere = /^[.!)\]"'”’\x60*]*[ \t]*(?:\r?$|\r?\n|\||,|;|\()/.test(after) || /^\.[ \t]+[A-Z]/.test(after);
  const phrase = /phrase/i.test(head);
  if (phrase && separator !== 'is') {
    const line = /^[^\n|]{3,200}/.exec(rest)?.[0].replace(/[.;,)]?\s*$/, '') ?? ''; const words = line.split(/[ \t]+/);
    if (words.length >= 3 && words.length <= 10 && words.every((w) => /^[A-Za-z][A-Za-z-]*\d{0,4}$/.test(w)) && !INSTRUCTION.test(words[0]!) && words.slice(1).every((w) => !prose().has(w.toLowerCase()))) return [at, at + line.length];
  }
  if (prose().has(bare)) return null;
  if (strongShape(token)) return [at, at + token.length];
  if (needsShape) return null;
  if (nextLine) return endsHere ? [at, at + token.length] : null;   // alone on its line
  if (separator === 'is') return endsHere && /^[A-Za-z]{4,}$/.test(token) && !DESCRIBING.test(token) ? [at, at + token.length] : null;
  // `:` or `=`: a plain word is the value only when nothing else follows it on the line or cell ("Password: ask the supervisor" is a sentence)
  return endsHere ? [at, at + token.length] : null;
}

const CODE_VALUE = /["'“\x60]?([#*]?\d(?:[ -]?\d){2,9}[#*]?)(?![\d.,]\d)(?![A-Za-z0-9])(?![ \t]{0,2}(?:mm|cm|Nm|kg|kN|bar|psi|°|%)(?![A-Za-z]))/y;
const PIN_VALUE = /["'“\x60]?(\d{3,8})(?![\d]|[.,]\d|[ \t]*(?:mm|cm|m\b|in\b|°|Nm|kg|kN|bar|psi|V\b|A\b|%))(?![A-Za-z])/y;
/** "enter the code 4821", "by keying in code 0000". "Fault code", "job code", "type code" are not access codes: only "the code" or an access word may stand before `code`. */
const enterCode = lazy(() => new RegExp(String.raw`(?<![A-Za-z])(?:enter|entering|type in|typing in|key in|keying in|punch in)(?:[ \t]{1,4}(?:the|this|a|your))?(?:[ \t]{1,4}${ACCESS_WORD})?[ \t]{1,4}code(?![a-z])[ \t]*(?:\bis\b[ \t]*|[:=][ \t]*)?([#*]?\d(?:[ -]?\d){2,7}[#*]?)(?![\d.,]\d)(?![A-Za-z0-9])`, 'i'));

/** Markup, command options. */
const MARKUP = /<([A-Za-z0-9_:.-]{0,40}(?:password|passwd|pwd|secret|token|api[_-]?key)[A-Za-z0-9_.-]{0,40})(?:[ \t][^<>\n]{0,100})?>([^<>\n]{3,200})<\/\1>/i;
const OPTION = /(?<![A-Za-z0-9-])--[a-z0-9-]{0,30}(?:password|passwd|pwd|secret|token|api-?key)[ \t]{1,4}(?!-)["']?([^\s"'|;&]{3,200})/i;
const MYSQL_P = /(?<![A-Za-z])mysql[a-z_]{0,12}(?![A-Za-z])[^\n]{0,200}?[ \t]-p([^\s'"-][^\s'"]{2,200})/;
const CURL_U = /(?<![A-Za-z])curl(?![A-Za-z])[^\n]{0,200}?[ \t](?:-u|--user)[ \t]{1,4}["']?[^\s:'"]{1,80}:([^\s'"]{1,200})/;
const SSHPASS = /(?<![A-Za-z])(?:sshpass|docker[ \t]{1,4}login(?![A-Za-z])[^\n]{0,160}?)[ \t]{1,4}-p[ \t]{0,4}["']?([^\s"'|;&-][^\s"'|;&]{2,200})/;
const NET_USE_BEFORE = /(?<![A-Za-z])net[ \t]{1,4}use(?![A-Za-z])[^\n]{0,200}?[ \t]([^\s/\\"'][^\s"']{2,200})[ \t]{1,4}\/user:/i;
const NET_USE_AFTER = /(?<![A-Za-z])net[ \t]{1,4}use(?![A-Za-z])[^\n]{0,200}?\/user:[^\s"']{1,80}[ \t]{1,4}([^\s/\\"'][^\s"']{2,200})/i;
/** An environment-style NAME of a secret and what it is set to (`SECRET_KEY_BASE=...`). `TOKENS` is a count. */
const ENV_NAME = /(?<![A-Za-z0-9_])((?:[A-Z0-9]{0,30}_){0,6}(?:[A-Z0-9]{0,30}(?:SECRET|PASSWORD|PASSWD|TOKEN)(?!S)[A-Z0-9]{0,30}(?:_[A-Z0-9]{1,30}){0,6}|[A-Z0-9]{1,30}_KEY(?![A-Z0-9_])))[ \t]{0,4}[:=][ \t]{0,4}["']?([^\s"',;|]{3,200})/;
const COOKIE = /(?<![A-Za-z-])(?:set-)?cookie[ \t]{0,4}:[ \t]{0,4}([^\n]{6,2000})/i;
/** "Credentials: admin / xyz", "Login: admin / xyz": the second of the pair. */
const PAIR = /(?<![A-Za-z])(credentials?|creds|log-?ins?)["'”*_\x60]{0,3}[ \t]{0,4}(?:[:=]|[-–—](?=[ \t]))[ \t]{0,8}\*{0,2}[^\s/|]{1,80}[ \t]{1,4}\/[ \t]{1,4}([^\s|,;]{3,200})/i;
/** "PW:", "Pass:": also everyday words ("pass: no leaks"), so only a value that cannot be one. */
const SHORT_HEAD = /(?<![A-Za-z])(?:pw|PW|Pw|Pass|PASS)["'”*_\x60]{0,3}[ \t]{0,4}[:=][ \t]{0,8}\*{0,2}([^\s|,;"']{6,100})/;
/** A line that is only a secret's head word (a heading "## Password"): the value may stand under it, alone on its line. */
const HEAD_LINE = /(?:^|\n)[ \t]{0,3}(?:#{1,6}[ \t]{1,4})?(?:[^\n]{0,80}› )?(?:\*{1,2})?(?:(?:admin|user|root|login|default|new|wi-?fi|network|panel|hmi)[ \t]{1,3})?(?:password|passwd|passphrase|passcode|passwort|kennwort)s?(?:\*{1,2})?[ \t]{0,4}#{0,6}[ \t]{0,4}\r?(?=\n)/i;
/** The first line that holds anything, when it is ONE token that is not a plain word: it holds a digit or a symbol, or mixes case after its first letter. "Overview" or "Responsibilities" under "## Password" is a heading's text (a password that is one plain word alone under a heading is a documented limit). */
const LONE_VALUE = /(?:[ \t\r]{0,40}\n){0,4}[ \t]{0,8}(?:(?:[-*+]|>)[ \t]{1,4})?(?:\*\*|\x60)?([^\s|\x60]{4,80}?)(?:\*\*|\x60)?[ \t]{0,4}\r?(?=\n|$)/y;
export function loneValue(text: string, at: number): [number, number] | null {
  LONE_VALUE.lastIndex = at; const m = LONE_VALUE.exec(text); if (!m) return null;
  const v = m[1]!; const bare = v.replace(/[.,:;!?]+$/, '');
  if (bare.length < 4 || !notAWord(bare) || prose().has(bare.toLowerCase()) || BLANK.test(v) || PLACEHOLDER_VALUE.test(v) || VARIABLE_NAME.test(v)) return null;
  const start = at + m[0].lastIndexOf(v); return [start, start + bare.length];
}
const LIST_ITEM = /^[ \t]{0,12}(?:[-*+]|\d{1,3}[.)])[ \t]{1,4}/;
/** What a label's head word opens: a secret (masked for every reader), a short access code, or a personal detail. */
export type LabelTier = 'sure' | 'code' | 'weak' | 'listed' | 'personal';
const SURE_LAST = /(?:pass[ _-]?words?|passwd|pass[ _-]?phrases?|pass[ _-]?codes?|passwort|kennwort|contrase(?:ñ|n)a|mot de passe|credentials|api[ _-]?keys?|(?:wi-?fi|network)[ _-]keys?|tokens?|secrets)$/i;
const CODE_LAST = /(?:(?:access|door|gate|alarm|lock|safe|keypad|key[ -]?pad|entry|security|panel|vault|unlock|override|admin|engineer|supervisor)[ _-](?:codes?|pins?|combinations?)|(?<![A-Za-z])PINs?)$/i;
const bareLabel = (s: string): string => s.replace(/\([^)\n]{0,60}\)/g, '').replace(/[*_\x60#]/g, '').replace(/[\s:.]+$/, '').trim();
/** A secret's head word FIRST and in the plural ("Passwords for the HMI panels", "API keys", "Tokens (service accounts)"). */
const PLURAL_FIRST = /^(?:passwords|passcodes|passphrases|credentials|api[ _-]?keys|tokens|secrets)(?![a-z])/i;
/** The singular, followed only by a word for a list: "Password list", "Token register". */
const SURE_LISTED = /^(?:password|passwd|passcode|passphrase|credential|api[ _-]?key|token|secret)[ _-](?:list|table|sheet|register)$/i;
/** A heading that begins with a secret word in the plural IS the label when nothing but a number, a word for a list, or a short qualifier that names a place or a system follows ("Passwords 2026", "API keys for the HMI panels",
 *  "Credentials - plant network"). Any other such heading is a heading ABOUT the topic ("Tokens per minute", "Secrets of a good weld", "API keys overview"): what has a value's shape under it is only `listed`. */
const ABOUT = /(?<![a-z])(?:per|overview|polic(?:y|ies)|rules?|guides?|how|why|tips|of an?|and how|rotation|management|reset|history|statistics|usage|limits?|quotas?)(?![a-z])/i;
function isTheLabel(h: string): boolean {
  const rest = h.replace(PLURAL_FIRST, '').replace(/^[ \t]*\d{1,4}(?![\p{L}\p{N}])/u, '').trim();
  if (!rest || /^[-_ ]*(?:list|table|sheet|register)(?:[ \t]+\d{1,4})?$/i.test(rest)) return true;
  const q = /^(?:[-–—:]|(?:for|of)(?![a-z]))[ \t]*(.*)$/i.exec(rest);
  return !!q && !ABOUT.test(rest) && q[1]!.split(/[ \t]+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length <= 4;
}
/** WORDS WITH AN EVERYDAY MEANING ("secrets", "token(s)": "Secrets of the trade", "Max tokens"). They are the label only when the heading IS the word, with or without a number or a word for a list; every other heading that begins
 *  or ends with one is only `listed`. A heading that also holds a word with no other meaning ("Passwords and tokens", "Access tokens") is read by that word. */
const AMBIGUOUS_AT_AN_END = /^(?:secrets|tokens)(?![a-z])|(?:secrets|tokens?)$/i;   // (at the end also inside a longer word: "CORTEX_OUTPUT_CAP_TOKENS", whose underscores are not read)
const AMBIGUOUS_ALONE = /^(?:secrets|tokens?)(?:[ \t]+\d{1,4})?(?:[-_ \t]+(?:list|table|sheet|register)(?:[ \t]+\d{1,4})?)?$/i;
const UNAMBIGUOUS = /pass[ _-]?(?:words?|phrases?|codes?)|passwd|passwort|kennwort|contrase(?:ñ|n)a|mot de passe|credentials|api[ _-]?keys?|(?:wi-?fi|network)[ _-]keys?|(?<![A-Za-z])(?:access|auth|refresh|bearer|api)[ _-]?tokens?(?![a-z])/i;
/** A label of machine-made KEYS AND TOKENS and of nothing else ("API keys", "ANTHROPIC_API_KEY", "Access tokens"): what stands under it is read by shape, as such values are long and mixed and documentation about them is common. Under
 *  every other sure label (passwords, passcodes, PINs, logins, credentials, secrets, Wi-Fi keys) a named line is masked whole (`wholeValue`). One password word in the label decides for that. */
export const keyLabel = (label: string): boolean => { const h = bareLabel(label); return /(?:api|access|licen[cs]e|encryption|recovery|signing|master|private|secret)[ -]?keys?|tokens?(?![a-z])/i.test(h) && !/pass[ -]?(?:words?|phrases?|codes?)|passwd|pwd|passwort|kennwort|contrase|mot de passe|log[ -]?ins?|credentials|(?<![A-Za-z])PINs?(?![a-z])/i.test(h); };
/** THE PLURAL AND THE LIST-LIKE FORMS OF "LOGIN" are a sure label: "Logins", "Login details / data / list / table / sheet", with a number or a short qualifier ("Logins for the HMI panels"); before them only words that
 *  say WHOSE they are (a user or a system: "HMI logins", "Admin logins"), at most three. The singular "Login" and "Login <another word>" are no label: they head ordinary procedure sections, as do "Failed logins" and
 *  "Remote logins". Nor is a heading about the topic ("Logins per shift"). */
const WHOSE = /^(?:(?:admin|administrator|user|operator|guest|service|engineer|maintenance|technician|supervisor|manager|root|hmi|plc|scada|panel|server|router|database|db|vpn|wi-?fi|network|system|plant|account)s?|switch(?:es)?|and|&)$/i;
const LOGIN_FORM = /(?<![A-Za-z])(?:log-?ins|log-?in[ _-](?:details|data|list|table|sheet))(?![A-Za-z])/i;
function loginList(h: string): boolean {
  const m = LOGIN_FORM.exec(h); if (!m || ABOUT.test(h)) return false;
  const before = h.slice(0, m.index).split(/[ \t]+/).filter(Boolean); if (before.length > 3 || !before.every((w) => WHOSE.test(w))) return false;
  const rest = h.slice(m.index + m[0].length).replace(/^[ \t]*\d{1,4}(?![\p{L}\p{N}])/u, '').trim(); if (!rest) return true;
  const q = /^(?:[-–—:]|(?:for|of)(?![a-z]))[ \t]*(.*)$/i.exec(rest);
  return !!q && q[1]!.split(/[ \t]+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length <= 4;
}
/** A HEADING labels everything under it when its head word is its LAST word ("Panel passwords"), when it is the label in the plural (above), or a list of them. "Password policy" is a heading about a policy. */
export function headingLabel(heading: string): Exclude<LabelTier, 'personal'> | undefined {
  if (heading.length > 120) return undefined; const h = bareLabel(heading).replace(/^\d{1,3}(?:\.\d{1,3}){0,4}[.)]?[ \t]+/, '');
  const weak = weakLabel(h); if (weak) return 'weak';
  if (AMBIGUOUS_AT_AN_END.test(h) && !UNAMBIGUOUS.test(h)) return AMBIGUOUS_ALONE.test(h) ? 'sure' : 'listed';
  if (SURE_LAST.test(h) || SURE_LISTED.test(h) || (/pass[ -]?(?:word|code)/i.test(h) && /log-?ins?$/i.test(h)) || (PLURAL_FIRST.test(h) && isTheLabel(h)) || loginList(h)) return 'sure';
  if (CODE_LAST.test(h)) return 'code';
  return PLURAL_FIRST.test(h) ? 'listed' : undefined;
}
/** "Credentials", "Certificates", "Qualifications": words for a welder's certificates as much as for passwords. With no word beside them that says which, what stands under them is only `listed`. */
const WEAK_WORD = /(?:^|(?<![A-Za-z]))(?:credentials?|certificates?|qualifications?)$|^(?:credentials|certificates|qualifications)(?![a-z])(?![ _-]{1,3}(?:policy|policies|rules?|resets?|management|requirements?|expiry|expiration|checks?|rotation|guidance|guides?|guidelines?|procedures?|handling|standards?|training|audits?|reviews?|manager)(?![a-z]))|^(?:credential|certificate|qualification)[ _-](?:list|table|sheet|register)$/i;
/** (a word beside them that says secrets) */
const STRONG_BESIDE = /pass[ _-]?(?:word|phrase|code)|passwd|pwd|log[ _-]?ins?|(?<![A-Za-z])(?:key|keys|token|tokens|secrets?|api|ssh|vpn|wi-?fi|network|admin|root|database|db|server|system|service accounts?)(?![A-Za-z])/i;
const weakLabel = (h: string): boolean => WEAK_WORD.test(h) && !STRONG_BESIDE.test(h);
const COLON_END = /:[ \t*_]*\r?$/;
/** A line that is bold and nothing else ("**Passwords**"): a lead-in without a colon. (One token with a secret's shape in bold is a value.) */
const BOLD_ALONE = /^[ \t]{0,3}(?:\*\*|__)([^\n*_]{1,80})(?:\*\*|__)[ \t]*\r?$/;
const boldTitle = (line: string): string | undefined => { const v = BOLD_ALONE.exec(line)?.[1]?.trim(); return v === undefined || (!/\s/.test(v) && notAWord(v)) ? undefined : v; };
/** A line that introduces what follows it: a short line ending in `:`, or a bold line alone. */
export const leadInLine = (line: string): boolean => (line.length <= 160 && COLON_END.test(line)) || boldTitle(line) !== undefined;
/** What a lead-in line names; undefined = nothing that is masked (or not a lead-in). */
export function leadLabel(line: string): LabelTier | undefined {
  if (line.length > 160) return undefined; const bold = boldTitle(line); if (bold !== undefined) return headingLabel(bold);
  if (!COLON_END.test(line)) return undefined; const t = bareLabel(line.replace(/^[ \t>]{0,8}(?:(?:[-*+]|\d{1,3}[.)])[ \t]{1,4})?/, ''));
  if (!t) return undefined; const h = headingLabel(t); if (h && h !== 'listed') return h;
  if (codeHead().test(t)) return 'code'; if (weakLabel(t)) return 'weak'; if (SURE_HEAD.test(t)) return 'sure';
  return /(?:phone|telephone|mobile)[ -]?numbers?|home address|addresses|dates? of birth|e-?mail addresses/i.test(t) ? 'personal' : undefined;
}

// ---- where a label ends --------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** In what was carried from above a passage: the cut between two passages, counted here as a blank line (0.14.0 did not see it: released-rules.ts). */
export const CUT = '\u0002';
/** WHAT A LABEL COVERS. `level` 0 = the block a lead-in (or a label that ends its line) introduces; 1 to 6 = the section of a heading of that depth. The rest is the block's shape, learned from its first entry. */
export interface Block { level: number; /** true = list items; false = plain lines */ list?: boolean; /** plain or listed `name: value` lines */ named?: boolean; /** how many words the last name had */ words?: number; /** the first word of the last entry */ first?: string; blank?: boolean; table?: boolean; /** sentences before the first entry */ intro?: number;
  /** an entry has been read */ seen?: boolean; /** a blank line stood above the first entry */ spaced?: boolean; /** two entries stood with no blank line between them */ tight?: boolean; /** the last line that led on was a group line */ grouped?: boolean }
const HEADING_LINE = /^[ \t]{0,3}(#{1,6})[ \t]/;
const FENCE = /^[ \t]{0,3}(?:\x60{3}|~{3})/;
/** (walked from the end: a pattern anchored at the end retries from every place of a long run of dots) */
const trimTail = (s: string): string => { let i = s.length; while (i > 0 && ' \t\r.;,'.includes(s[i - 1]!)) i--; return s.slice(0, i); };
const bodyOf = (line: string): string => trimTail(line.replace(LIST_ITEM, '').replace(/^[ \t>]+/, ''));
export const firstWord = (line: string): string => (/[\p{L}\p{N}]+/u.exec(bodyOf(line))?.[0] ?? '').toLowerCase();
const separatorAt = (body: string): number => Math.max(body.lastIndexOf(':'), body.lastIndexOf('='), body.lastIndexOf(' - '), body.lastIndexOf(' – '), body.lastIndexOf(' — '));
// ---- the value of one line under a label ---------------------------------------------------------------------------------------------------------------------------------------------------------------
/** What parts a name from its value. A dash or a slash may as well open a note ("V - HMI 1"): `soft`. */
const NAME_SEPARATOR = /->|=>|→|:(?!\/\/)|=|\||(?<=[ \t])(?:[-–—]|\/)(?=[ \t])/g;
const QUALIFIER_WORD = /^(?:old|new|current|previous|temp|temporary|initial|is|was|now)$/i;
const VALUE_LINK = /^(?:\/|\||&|->|=>|→|or|and|new|old|then)$/i;
const SYMBOL = /[!@#$%^&*+?]/;
const DIGIT_CODE = /[#*]?\d(?:[ -]?\d){2,9}[#*]?(?![\d.,]\d)(?![A-Za-z0-9])/y;
/** A file path, a wildcard, a setting written whole: not a value, whatever its shape. */
const NOT_SECRET = /^[.~]?\/[\w.\/-]*$|^~\/|[-_.]\*$|^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+=/;
/** A model or package name (`vendor/name-1`): not a value when it is only the first word of a line that goes on. */
const ID_LIKE = /^[\w-]+\/[\w.:-]+$/;
/** Words that stand before a note: what a value is followed by when the line goes on. */
const NOTE_DELIMITER = /,(?=[ \t]|$)|;| #| \/\/| [-–—] | \/ |->|=>|→|:|=|\|/;
/** A STRONG secret's shape: at least 8 characters and no space, two of (a lower-case and an upper-case letter together, a digit, a symbol), and not something else that looks like that: a path, an address, `NAME=value`, a command option,
 *  program text, or a version, standard or part number (letters and digits joined only by `- . _ : /`: "EN-9606-1", "v1.2.3", "ISO-9001:2015", "GlobalProtect-6.2"). */
const STRONG_SYMBOL = /[!@#$%^&*+=?~{}\\£€§]/;
const JOINED_GROUPS = /^[A-Za-z0-9]+(?:[-._:\/][A-Za-z0-9]+)+$/;
const NOT_STRONG = /:\/\/|\]\(|^[.~]?\/|^~|^[A-Za-z]:\\|^\\\\|^www\.|^-|^[A-Za-z_][\w.-]*=|^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$|\.(?:txt|md|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|xml|ini|cfg|conf|log|zip|png|jpe?g|exe|dll|sh|py|js|ts|html?)$/i;
export function strongSecret(v: string): boolean {
  if (v.length < 8 || Number(/[a-z]/.test(v) && /[A-Z]/.test(v)) + Number(/\d/.test(v)) + Number(STRONG_SYMBOL.test(v)) < 2) return false;
  return !(JOINED_GROUPS.test(v) || NOT_STRONG.test(v) || DATE_OR_TIME.test(v) || BLANK.test(v) || PLACEHOLDER_VALUE.test(v) || VARIABLE_NAME.test(v) || CODE_TEXT.test(v));
}
/** Every token from `from` on that has a strong secret's shape, without the marks around it. */
function strongPieces(text: string, from: number): Piece[] {
  const out: Piece[] = []; const token = /[^ \t\r]+/g; token.lastIndex = from;
  for (let m = token.exec(text); m; m = token.exec(text)) {
    const raw = m[0]; if (raw.length > 200) continue;   // (no password; and the trimming below costs the square of a long run of marks)
    const value = raw.replace(/^(?:\*\*|__|[\x60"'“‘(\[]|(?:new|old|was|now|spare|backup|pw|password)[:=])+/i, '').replace(/(?:\*\*|__|[\x60"'”’.,;:)\]])+$/, '');
    if (strongSecret(value)) { const start = m.index + raw.indexOf(value); out.push({ start, end: start + value.length, value }); }
  }
  return out;
}
interface Piece { start: number; end: number; value: string }
// ---- in a label's sure scope -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** IN A LABEL'S SURE SCOPE NO SHAPE DECIDES: on a line that has a name and a separator, and in every cell of a table row but the first, EVERYTHING after the separator is masked as one, whatever it holds (a user name, marks, a note,
 *  several values). The name stays readable; a part that is empty or only punctuation is left. A guess at which word is the password is defeated by whatever stands after it. */
const NAME_MARK = new RegExp(NAME_SEPARATOR.source);
const HARD_MARK = /->|=>|→|:(?!\/\/)|=|\|/;
const HOLDS_A_VALUE = /[\p{L}\p{N}!@#$%^&+?~]/u;
const blankNotes = (s: string): string => (s.includes('(') ? s.replace(/\([^()]{0,200}\)/g, (m) => ' '.repeat(m.length)) : s);
const PLACEHOLDERS = /\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):[^\]\n]{0,120}\]/g;
/** Where the value part of a line starts; undefined = the line has no name and separator. */
function valueStart(body: string): number | undefined {
  const open = blankNotes(body);   // (a separator inside a note parts nothing)
  let m = NAME_MARK.exec(open);
  // (a spaced dash or slash after more than eight words is a sentence's, not the end of a name)
  if (m && /^[-–—/]$/.test(m[0]) && open.slice(0, m.index).split(/[ \t]+/).filter(Boolean).length > 8) m = HARD_MARK.exec(open);
  return m ? m.index + m[0].length : undefined;
}
/** The part of `body` from `from` on, as one piece (cut only around a placeholder that stands in it, which is never taken again); and, inside it, each token with a value's shape, so that a name made from the text (the entity graph)
 *  cannot repeat one of them. The pieces overlap: they become one mask. */
function wholeValue(body: string, from: number): Piece[] {
  let start = from; const head = body.slice(0, from);
  for (const mark of ['**', '__']) if (body.startsWith(mark, start) && head.split(mark).length % 2 === 0) start += 2;   // (the closing mark of a bold name stays with the name)
  const out: Piece[] = []; let inners = 0;
  const add = (a: number, b: number): void => {
    const part = body.slice(a, b); const value = part.trim(); if (!HOLDS_A_VALUE.test(value)) return;
    const at = a + part.indexOf(value); out.push({ start: at, end: at + value.length, value });
    const token = /[^ \t\r]+/g;
    for (let m = token.exec(value); m && inners < 64; m = token.exec(value)) {
      if (m[0].length > 200) continue;
      const inner = m[0].replace(/^(?:\*\*|__|[\x60"'“‘(\[])+/, '').replace(/(?:\*\*|__|[\x60"'”’.,;:)\]])+$/, '');
      if (inner.length >= 6 && inner !== value && notAWord(inner)) { const i = at + m.index + m[0].indexOf(inner); out.push({ start: i, end: i + inner.length, value: inner }); inners++; }
    }
  };
  let last = start;
  for (const m of body.matchAll(PLACEHOLDERS)) { if (m.index < start) continue; add(last, m.index); last = m.index + m[0].length; }
  add(last, body.length);
  return out;
}
/** Where the value or values of one item, line or cell stand. The value is the FIRST token after the name's separator, or the first token of a bare item, when it has a value's shape; what follows it is a note ("(HMI 1)",
 *  ", until March", " - spare") and neither prevents the mask nor is masked. A second value joined to it ("V1 / V2", "old V1 new V2") is taken too. A line that reads on as a sentence has none, except what already stood
 *  alone after the last separator. */
/** A USER NAME BEFORE ITS PASSWORD ("HMI: admin / siemens2024", "PLC: operator Ab#12x"): the value part is two words and the LAST one has a value's shape (a digit, a symbol or mixed case; 4 characters or more): it is the password, the
 *  name stays readable. With only a space between them the first must be a listed user word ("see S7-1500", "fitted DIN-933" are no pair); with a mark between them ( / | , - -> \ & ) any word of letters. More words are taken only
 *  when every one before the last is a user word ("user admin pw X"). */
const USER_WORD = /^(?:admin|administrator|user|username|root|operator|service|guest|login|superuser|supervisor|engineer|maintenance|sysadmin|dba|manager|technician|pw|pwd|pass|password)$/i;
const UNIT_FIGURE = /^[+\-±]?\d+(?:[.,]\d+)?(?:m?bar|psi|k?Pa|MPa|[mk]?V|mA|[mk]?W|Nm|kNm|mm2?|cm|km|kg|Hz|kHz|rpm|ms|min|°C|%|[KMG]bps|[KMG]B)$|^\d{1,3}[AVW]$/i;
const BARE_MARK = /^(?:[/|\\&,;:=]+|[-–—]+|->|=>|→)$/;
function pairedPassword(open: string, from: number): Piece | undefined {
  const token = /[^ \t\r]+/g; token.lastIndex = from; const found: Array<{ value: string; start: number; end: number }> = []; let marked = false;
  for (let m = token.exec(open); m; m = token.exec(open)) {
    if (BARE_MARK.test(m[0])) { if (found.length) marked = true; continue; }
    if (found.length === 6 || m[0].length > 200) return undefined;
    if (found.length && /[,:=/|]$/.test(open.slice(0, found[found.length - 1]!.end + 1))) marked = true;
    const value = m[0].replace(/^(?:\*\*|__|[\x60"'“‘(\[])+/, '').replace(/(?:\*\*|__|[\x60"'”’.,;:)\]])+$/, ''); const start = m.index + m[0].indexOf(value);
    if (value) found.push({ value, start, end: start + value.length });
  }
  const last = found[found.length - 1]; if (found.length < 2 || !last) return undefined;
  const before = found.slice(0, -1).map((f) => f.value);
  if (!(before.every((w) => USER_WORD.test(w)) || (before.length === 1 && marked && /^\p{L}+$/u.test(before[0]!)))) return undefined;
  const v = last.value;
  if (v.length < 4 || !notAWord(v) || v.includes('://') || UNIT_FIGURE.test(v) || DATE_OR_TIME.test(v) || NOT_SECRET.test(v) || BLANK.test(v) || PLACEHOLDER_VALUE.test(v) || VARIABLE_NAME.test(v) || CODE_TEXT.test(v)) return undefined;
  return last;
}
function valuePieces(body: string, code: boolean, read?: 'line' | 'cell'): Piece[] {
  const text = body.length > 400 ? body.slice(0, 400) : body;
  const open = text.includes('(') ? text.replace(/\([^()]{0,200}\)/g, (m) => ' '.repeat(m.length)) : text;   // (a separator inside a note parts nothing)
  const seps: Array<{ at: number; end: number; mark: string }> = [];
  for (const m of open.matchAll(NAME_SEPARATOR)) { seps.push({ at: m.index, end: m.index + m[0].length, mark: m[0] }); if (seps.length >= 8) break; }
  const token = /[^ \t\r]+/g;
  /** the token at `from` (words such as "old" passed over), as a value if it is one */
  const at = (from: number): Piece | undefined => {
    token.lastIndex = from; let m = token.exec(text);
    for (let i = 0; i < 2 && m && QUALIFIER_WORD.test(m[0]); i++) m = token.exec(text);
    if (!m) return undefined;
    const raw = m[0]; const value = raw.replace(/^(?:\*\*|__|[\x60"'“‘(])+/, '').replace(/(?:\*\*|__|[\x60"'”’.,;:)])+$/, ''); const start = m.index + raw.indexOf(value);
    if (code) { DIGIT_CODE.lastIndex = start; const d = DIGIT_CODE.exec(text); return d ? { start, end: start + d[0].length, value: d[0] } : undefined; }
    if (value.length < 4 || value.includes('://') || value.includes('\x60') || /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+(?:\(|$)|\(\)/.test(value) || CODE_TEXT.test(value) || NOT_SECRET.test(value)) return undefined;   // (a name in a program, a path)
    if (DATE_OR_TIME.test(value) || BLANK.test(value) || PLACEHOLDER_VALUE.test(value) || VARIABLE_NAME.test(value) || prose().has(value.toLowerCase()) || !notAWord(value)) return undefined;
    return { start, end: start + value.length, value };
  };
  const words = (from: number, to: number): number => open.slice(from, to).split(/[ \t]+/).filter(Boolean).length;
  const out: Piece[] = [];
  // the first token of the line: a bare item's value
  let first = at(0); const name = seps[0];
  if (first && !code) {
    const alone = !name && !text.slice(first.end).replace(/[\x60"'”’*_.,;:)\]]+/g, '').trim();
    // (a word of mixed case alone says little: with more than a short note after it, "DeepSeek (the default provider)" is a name)
    const shaped = SYMBOL.test(first.value) || (!(name && !/^[-–—/]$/.test(name.mark)) && (/\d/.test(first.value) || !name && text.slice(first.end).split(/[ \t]+/).filter(Boolean).length <= 3));
    if (!alone && !(shaped && !ID_LIKE.test(first.value) && (!name || /^[-–—/]$/.test(name.mark) || SYMBOL.test(first.value)) && open.slice(first.end).split(NOTE_DELIMITER, 1)[0]!.trim().split(/[ \t]+/).filter(Boolean).length <= 3)) first = undefined;
  } else if (first && name && !/^[-–—/]$/.test(name.mark)) first = undefined;
  if (first) out.push(first);
  // the first token after the name's separator ("name: value"; a slash only after a name that says whose it is)
  if (!(first && SYMBOL.test(first.value)) || (name && !/^[-–—/]$/.test(name.mark))) {
    if (name && words(0, name.at) <= 8 && !VARIABLE_NAME.test(text.slice(0, name.at).trim()) && (name.mark !== '/' || USER_LIKE.test(text.slice(0, name.at)))) {
      const v = at(name.end); if (v && !out.some((o) => o.start === v.start)) out.push(v);
    }
  }
  // and what stands alone after the last separator (a long name, a second colon; when the line is READ, also beside a value found already: "V (new: W)", "V; backup: W")
  const free = (p: Piece): boolean => !out.some((o) => p.start < o.end && p.end > o.start);
  if ((read || !out.length) && body.length <= 160 && !body.includes('://')) {
    const cut = Math.max(body.lastIndexOf(':'), body.lastIndexOf('='), body.lastIndexOf(' - '), body.lastIndexOf(' – '), body.lastIndexOf(' — '));
    if (cut >= 0) { const tail = body.slice(cut + 1).replace(/^[ \t\-–—]+/, ''); if (!/\s/.test(tail)) { const v = at(body.length - tail.length); if (v && free(v)) out.push(v); } }
  }
  // a dash or a slash before the name's own mark ("- hall - admin: V spare": a nested list that a Word file gives as one line): the mark after it names the value too
  if (read && name && /^[-–—/]$/.test(name.mark)) { const own = seps.find((x) => !/^[-–—/]$/.test(x.mark)); if (own && words(name.end, own.at) <= 8) { const v = at(own.end); if (v && free(v)) out.push(v); } }
  // a second value joined to the last one
  for (let i = 0; i < 4 && out.length; i++) {
    token.lastIndex = out[out.length - 1]!.end; let link = token.exec(text); if (link && !VALUE_LINK.test(link[0])) link = token.exec(text);
    if (!link || !VALUE_LINK.test(link[0])) break;
    const v = at(link.index + link[0].length); if (!v || !free(v)) break; out.push(v);
  }
  if (read && !code && (name || read === 'cell')) { const p = pairedPassword(open, read === 'cell' && !name ? 0 : name!.end); if (p && free(p)) out.push(p); }
  // NAME: ... : every token after the name's separator with a STRONG secret's shape, wherever it stands ("HMI: admin / W", "V now W", "(old W)"). A table cell has its name in the first column.
  if (read && !code && (name || read === 'cell')) for (const p of strongPieces(body, read === 'cell' ? 0 : name!.end)) if (free(p)) out.push(p);
  return out;
}
/** A line that is `name: value` with one token, or holds a value by the rule above. */
const isEntry = (body: string): boolean => { const at = separatorAt(body); return (at > 0 && /^[^\s]+$/.test(body.slice(at + 1).replace(/^[ \t\-–—]+/, ''))) || valuePieces(body, false).length > 0 || valuePieces(body, true).length > 0; };
/** How many words stand before the first separator. */
const nameWords = (body: string): number => body.split(/->|=>|→|:|=|\||[ \t][-–—/][ \t]/, 1)[0]!.trim().split(/[ \t]+/).length;
/** A sentence: it ends in `.`, `?` or `!`, or is long and names no value. */
const isProse = (line: string, body: string): boolean => { const words = body.split(/\s+/).length; return (words >= 8 && !body.includes(':')) || (words >= 3 && /[.?!]["'”’)\]*_]{0,3}$/.test(line.trimEnd())); };
/** Do the items after a line such as "Hall 2:" go on in the form of the items before it (a list grouped under lines of its own)? Before the first item, any item does. */
function groupedList(b: Block, next: string): boolean {
  if (!next.trim()) return false; if (leadInLine(next)) return leadLabel(next) === undefined;   // (a group inside a group: that line decides)
  const item = LIST_ITEM.test(next); const body = bodyOf(next);
  if (b.list === undefined) return item || isEntry(body);
  // the same form: list items or plain lines, `name: value` or bare values, and a name of as many words (or one that begins the same): "admin:" and "service:" are one form, "Panel:" and "HMI panel 3:" are not
  return item === b.list && isEntry(body) && (b.named ? separatorAt(body) > 0 && (firstWord(next) === b.first || nameWords(body) === b.words) : separatorAt(body) <= 0 || valuePieces(body, false)[0]?.start === 0);
}
/** Does this line end what the label covers for sure? (The block's shape is learned on the way.) `next` = the next line that holds anything.
 *  A lead-in's block ends at a heading, at another lead-in line, at a sentence (one that is not an item of the list), or where the shape changes (list items, then a line that is none; plain `name: value` lines, then a blank line and a line of another form).
 *  A heading's section ends at a heading of the same or a higher level; there too another lead-in line starts its own block. An entry left blank ("HMI panel 3:") is no lead-in, and neither is a group line ("Hall 2:")
 *  followed by items of the same form. THIS IS THE SURE SCOPE ONLY: beyond it, up to the next heading, a value with a secret's shape is still `secret.listed` (underLabel). */
export function endsBlock(b: Block, line: string, next: () => string, paragraph?: () => readonly string[]): boolean {
  if (line === CUT) { b.blank = true; return false; }
  if (!line.trim()) { b.blank = true; return false; }
  const h = HEADING_LINE.exec(line);
  if (h) { if (b.level === 0 || h[1]!.length <= b.level) return true; delete b.list; delete b.named; delete b.first; b.blank = false; return false; }
  if (FENCE.test(line)) return true;
  if (line.trimStart().startsWith('|')) { if (b.level === 0) { if (b.list !== undefined) return true; b.table = true; } return false; }
  const item = LIST_ITEM.test(line); const word = firstWord(line);
  if (leadInLine(line)) {
    if (boldTitle(line) === undefined && ((item && b.list !== false) || (word !== '' && (word === b.first || word === firstWord(next()))))) { b.blank = false; b.grouped = true; return false; }
    if (leadLabel(line) === undefined && groupedList(b, next())) { b.blank = false; b.grouped = true; return false; }
    return true;
  }
  const body = bodyOf(line);
  if (b.level === 0) {
    if (b.table) return true;
    // A BLANK LINE ENDS THE SURE SCOPE of the entries a lead-in introduces (what follows is in the label's reach). A list's items stay one list; a bare token goes on in a block of bare tokens; and a paragraph that is
    // itself a list of entries, or holds a strong secret after a name, is a further part of the list (`furtherList`). Where blank lines also part the entries from each other (every paragraph of a Word file) or a group line was the last to lead on, a blank line says nothing.
    if (b.blank && b.seen && b.list !== true) {
      const bare = !b.named && !/\s/.test(body);
      if (b.grouped || (b.spaced && !b.tight) ? b.list === false && !(bare || separatorAt(body) > 0) : !(bare || (valueStart(body) !== undefined && furtherList(paragraph?.() ?? [line])))) return true;   // (a further list begins with a name: "Stores and yard" does not)
    }
    if (!(item && b.list !== false) && !isEntry(body) && isProse(line, body)) {
      // (a `name: value` line directly under plain entries of the same form is an entry, also when it ends in a full stop: "PLC: admin / x, spare unit.")
      const named = !b.blank && separatorAt(body) > 0;
      if (named && b.list === false && b.named && (word === b.first || nameWords(body) === b.words)) { b.first = word; b.tight = true; return false; }
      if (b.list !== undefined) return true; b.intro = (b.intro ?? 0) + 1; return b.intro > 2 && !(named && nameWords(body) <= 4);
    }
    if (b.list === true && !item && !/^[ \t]{2,}\S/.test(line)) return true;
  }
  const learned = item || separatorAt(body) > 0 || !/\s/.test(body) || isEntry(body);
  if (learned) { if (b.list === undefined) { b.list = item; b.named = separatorAt(body) > 0; } b.first = word; if (separatorAt(body) > 0) b.words = nameWords(body); }
  if (learned || valueStart(body) !== undefined) { if (!b.seen) { b.seen = true; if (b.blank) b.spaced = true; } else if (!b.blank) b.tight = true; b.grouped = false; }
  b.blank = false;
  return false;
}
/** IS THE PARAGRAPH after a blank line a further part of the list? Yes when a line of it has a strong secret after its name, or when it is a list itself: two lines and more, each a name and ONE value (or `user / value`,
 *  or a bare token), none of them a mail address or a `+` telephone number. A single ordinary line ("Contact: ...", "Owner: J. Smith") is not. */
function furtherList(lines: readonly string[]): boolean {
  let entries = 0; let other = false;
  for (const line of lines) {
    const body = bodyOf(line); if (!body) continue;
    const at = valueStart(body); const value = at === undefined ? body : body.slice(at).trim();
    // (a telephone number written unbroken is no strong secret)
    if (at !== undefined && strongPieces(body, at).some((p) => !/^\+?[\d().-]+$/.test(p.value))) return true;
    if (/^(?:[^\s\/|]+[ \t]+[\/|][ \t]+)?[^\s]+$/.test(value) && !/@[\w-]+\.[\w.-]+[,.;]?$|^\+[\d().\/-]+$/.test(value)) entries++; else other = true;
  }
  return entries >= 2 && !other;
}
/** The lines of the paragraph that begins at `at`: up to a blank line or a heading; `most` = how many characters on it looks (no more than a passage holds, for a question about the paragraph). */
function paragraphAt(text: string, at: number, most = 4000): string[] {
  const out: string[] = [];
  for (let from = at; from < text.length && from < at + most;) {
    const nl = text.indexOf('\n', from); const stop = nl < 0 ? text.length : nl; const line = text.slice(from, stop);
    if (!line.trim() || HEADING_LINE.test(line)) break; out.push(line); from = stop + 1;
  }
  return out;
}
const DATE_OR_TIME = /^(?:\d{1,4}([./-])\d{1,2}\1\d{1,4}|\d{1,2}:\d{2}(?::\d{2})?)$/;
/** THE LINES UNDER A LABEL, list items, short plain lines and table rows: each `name: value` or `value`, the value being what follows the last `:`, `=` or ` - `, or the whole line when it is one token; in a table, the cells of
 *  every column but the first (a table whose header declares its own secret column is read by that column). In the SURE scope of a sure label everything after a name's separator, and every cell but the first, is taken whole
 *  (`wholeValue`); a line with no name, the reach and a weak label go by shape: a value must not be a word (a digit, a symbol, mixed case inside), so sentences there mask nothing; for a code label it is a short run of digits. TWO SCOPES: the SURE scope is what the label introduces (`endsBlock`); its REACH goes on to the next heading (for a heading's section: the next heading of the
 *  same or a higher level), across group lines, sentences and subheadings, and what has a value's shape there is only `listed`. */
function lineReader(text: string, code: boolean, push: (start: number, end: number, user: boolean) => void, sure = false): { read: (line: string, lineAt: number, after: number) => void; found: () => number } {
  let found = 0; let declared = false;
  /** the values of one item or cell, `from` = where it starts in the text */
  const take = (body: string, from: number, what: 'line' | 'cell' = 'line'): void => {
    const pieces = valuePieces(body, code, what);
    const part = !sure ? undefined : what === 'cell' ? 0 : valueStart(body);
    if (part !== undefined) pieces.push(...wholeValue(body, part));
    else if (sure) { const p = pairedPassword(blankNotes(body), 0); if (p) pieces.push(p); }   // (no separator: user words and then a value, "admin operator V")
    // (who a line names matters to a weak label only, never in the sure scope)
    for (const p of pieces) { push(from + p.start, from + p.end, !sure && USER_LIKE.test(body.slice(0, p.start))); found++; }
  };
  const read = (line: string, lineAt: number, after: number): void => {
    if (!line.trim() || HEADING_LINE.test(line) || SETEXT_UNDER.test(line)) return;
    if (line.trimStart().startsWith('|')) {
      if (SEPARATOR_LINE.test(line)) return;
      const cells = cellsOfLine(line); const nl = text.indexOf('\n', after);
      if (SEPARATOR_LINE.test(text.slice(after, nl < 0 ? text.length : nl))) { declared = cells.some((c) => headerClass(normalizeHeader(c.text))?.class === 'secret'); return; }   // a header row
      // (in the row of a variable's name, words and short plain names are what it is for: notAValue)
      if (!declared) for (let k = 1; k < cells.length; k++) if (sure || !notAValue(cells[k]!.text, normalizeHeader(cells[0]!.text))) take(cells[k]!.text, lineAt + cells[k]!.start, 'cell');
      return;
    }
    if (leadInLine(line)) return;   // an entry left blank, a group line
    const mark = LIST_ITEM.exec(line)?.[0] ?? /^[ \t]{0,12}(?:>[ \t]{0,4})?/.exec(line)![0];
    take(trimTail(line.slice(mark.length)), lineAt + mark.length);
  };
  return { read, found: () => found };
}
/** A name that says whose password a line holds. Under "Credentials" alone, only such a line is sure. */
const USER_LIKE = /(?<![A-Za-z])(?:admin|administrator|user\d{0,3}|username|root|operator|service|guest|login|superuser|supervisor|engineer|maintenance|sysadmin|dba|manager|technician|hmi|plc|panel|server|router|switch|database|db|vpn|wi-?fi|account)(?![A-Za-z])/i;
/** The line under a setext heading. */
const SETEXT_UNDER = /^[ \t]{0,3}(?:={3,}|-{3,})[ \t]*\r?$/;
/** Is `line` (with `under` directly below it) a setext heading? Its depth, else 0. */
export const setextDepth = (line: string, under: string): number => (SETEXT_UNDER.test(under) && line.trim() && !LIST_ITEM.test(line) && !/^[ \t]*[#|>]/.test(line) && !SETEXT_UNDER.test(line) ? (under.includes('=') ? 1 : 2) : 0);
function underLabel(text: string, from: number, code: boolean, level: number, push: (start: number, end: number, user: boolean) => void, sure: boolean): { found: number; to: number; parted: boolean } {
  let at = from; let parted = false; const block: Block = { level }; const lines = lineReader(text, code, push, sure);
  const next = (): string => /[^\n]*\S[^\n]*/.exec(text.slice(at, at + 400))?.[0] ?? '';
  while (at < text.length) {
    const nl = text.indexOf('\n', at); const stop = nl < 0 ? text.length : nl; const line = text.slice(at, stop); const lineAt = at; at = stop + 1;
    const depth = setextDepth(line, lineAfter(text, at));
    if (depth && (level === 0 || depth <= level)) { at = lineAt; break; }
    if (endsBlock(block, line, next, () => paragraphAt(text, lineAt))) { at = lineAt; parted = !!block.blank && !!block.seen && !leadInLine(line); break; }
    lines.read(line, lineAt, at);
  }
  return { found: lines.found(), to: at, parted: parted && level === 0 };
}
/** THE FIRST PARAGRAPH AFTER THE BLANK LINE that ended a password label's list: on every line with a name and a separator the whole value part, whatever its shape, is `listed`: kept from models, agents and network callers,
 *  shown to a person. A line with no name and separator is read as the rest of the reach is; so is a row of a table. */
function firstAfterList(text: string, at: number, push: (start: number, end: number) => void): void {
  let lineAt = at;
  for (const line of paragraphAt(text, at, Infinity)) {
    const mark = LIST_ITEM.exec(line)?.[0] ?? /^[ \t]{0,12}(?:>[ \t]{0,4})?/.exec(line)![0];
    if (!line.trimStart().startsWith('|') && !leadInLine(line)) {
      const body = trimTail(line.slice(mark.length)); const part = valueStart(body);
      if (part !== undefined) for (const p of wholeValue(body, part)) push(lineAt + mark.length + p.start, lineAt + mark.length + p.end);
    }
    lineAt += line.length + 1;
  }
}
const lineAfter = (text: string, at: number): string => { const nl = text.indexOf('\n', at); return text.slice(at, nl < 0 ? Math.min(text.length, at + 200) : nl); };
/** Beyond the sure scope: from there to the next heading (of the label's level or higher; any heading for a lead-in). Returns where it stopped. */
function inReach(text: string, from: number, code: boolean, level: number, push: (start: number, end: number, user: boolean) => void): number {
  let at = from; const lines = lineReader(text, code, push);
  while (at < text.length) {
    const nl = text.indexOf('\n', at); const stop = nl < 0 ? text.length : nl; const line = text.slice(at, stop); const h = HEADING_LINE.exec(line);
    const depth = h ? h[1]!.length : setextDepth(line, lineAfter(text, stop + 1));
    if (depth && (level === 0 || depth <= level)) break;
    lines.read(line, at, stop + 1); at = stop + 1;
  }
  return at;
}
const SEPARATOR_LINE = /^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t\r]*$/;
/** The kinds of walk: a sure secret, a sure secret under a label of keys and tokens (by shape), a short code, a weak label (listed, but a line that names a user is sure), or a heading about secrets (listed only). */
type Walk = 'sure' | 'keys' | 'code' | 'weak' | 'listed';
/** One walk per stretch of text and kind: many label lines over the same lines cost what the lines cost, not their product. */
function walker(text: string, push: (start: number, end: number, found: 'sure' | 'code' | 'listed') => void): (from: number, kind: Walk, level?: number) => number {
  const done: Record<string, { from: number; to: number; found: number }> = {}; const reached: Record<string, { from: number; to: number }> = {};
  return (from, kind, level = 0) => {
    const w = (done[kind] ??= { from: 0, to: 0, found: 0 }); if (from >= w.from && from < w.to) return w.found;
    const code = kind === 'code';
    const u = underLabel(text, from, code, level, (start, end, user) => push(start, end, kind === 'weak' ? (user ? 'sure' : 'listed') : kind === 'keys' ? 'sure' : kind), kind === 'sure'); done[kind] = { from, to: u.to, found: u.found };
    if (kind === 'sure' && u.parted) firstAfterList(text, u.to, (a, b) => push(a, b, 'listed'));
    // the reach beyond it (what an earlier label of this kind has read already is not read again)
    const r = (reached[kind] ??= { from: 0, to: 0 }); const covered = u.to >= r.from && u.to < r.to; const start = covered ? r.to : u.to;
    const end = inReach(text, start, code, level, (a, b) => push(a, b, 'listed')); reached[kind] = { from: covered ? r.from : start, to: end };
    return u.found;
  };
}
/** A token that is not a plain word: it holds a digit or a symbol, or mixes case after its first letter. */
const notAWord = (v: string): boolean => /\d|[!@#$%^&*+=?~<>{}[\]\\]/.test(v) || (/.[A-Z]/.test(v) && /[a-z]/.test(v));
/** A label that ends its line with lines under it ("Passwords:" then a list): true when that took over (the line at `at` is a list item, or a value was found under it). */
function listValues(text: string, at: number, kind: Walk, under: (from: number, kind: Walk) => number): boolean {
  const first = text.lastIndexOf('\n', at - 1) + 1; const isList = LIST_ITEM.test(text.slice(first, at));
  return under(first, kind) > 0 || isList;
}
/** A lead-in line (ending in `:`, or bold and alone) or a heading line: one that names a secret or a code labels what follows. */
/** A heading underlined with = or -. */
const SETEXT_HEADING = /^([^\n]{1,120})\r?\n([ \t]{0,3}(?:={3,}|-{3,})[ \t]*)\r?$/m;
const LABEL_LINE = /^(?:[^\n]{0,158}:[ \t*_]{0,6}|[ \t]{0,3}#{1,6}[ \t][^\n]{0,120}|[ \t]{0,3}(?:\*\*|__)[^\n*_]{1,80}(?:\*\*|__)[ \t]*)\r?$/m;
/** "Password Qx7#..." with nothing between: only a value that cannot be an ordinary word. */
const SPACED = /[ \t]{1,4}(?![[(<{$-])([^\s|,;"'\x60]{6,100})/y;

const cellLabel = (cell: string): { kind: string; rule: string } | undefined => { const d = headerClass(normalizeHeader(cell)); return d?.class === 'secret' ? { kind: d.kind, rule: d.rule } : undefined; };
/** A secret-labelled row of a table: `| Wi-Fi key | xyz |`. */
function secretRows(text: string, out: Span[]): void {
  let at = 0;
  for (const line of text.split('\n')) {
    const lineAt = at; at += line.length + 1;
    const t = line.trim(); if (!t.startsWith('|') || !t.endsWith('|')) continue;
    const cells = cellsOfLine(line); if (cells.length < 2) continue;
    const d = cellLabel(cells[0]!.text); if (!d) continue;
    // a header row ("| Password | Changed on |") holds labels, not values
    if (cells.slice(1).every((c) => !/\d/.test(c.text) && /^[A-Z][a-z]+(?: [a-z]+){0,3}$/.test(c.text))) continue;
    // (a table laid on its side: the header of a row covers every cell of it that has a value's shape)
    for (let k = 1; k < cells.length; k++) {
      const v = cells[k]!; if (!v.text || v.text.length < 3 || prose().has(v.text.toLowerCase()) || notAValue(v.text, normalizeHeader(cells[0]!.text)) || /^\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):|^[-:]+$|\s\w+\s\w+/.test(v.text)) continue;
      if (k > 1 && (/\s/.test(v.text) || !notAWord(v.text) || DATE_OR_TIME.test(v.text))) continue;
      out.push({ class: 'secret', ...d, start: lineAt + v.start, end: lineAt + v.end });
    }
  }
}

/** The cells of one pipe-table line with their offsets in the line (trimmed). An escaped pipe stays inside its cell. */
export function cellsOfLine(line: string): Array<{ text: string; start: number; end: number }> {
  const cells: Array<{ text: string; start: number; end: number }> = []; let from = 0; let first = true;
  for (let i = 0; i <= line.length; i++) {
    if (i < line.length && (line[i] !== '|' || line[i - 1] === '\\')) continue;
    const raw = line.slice(from, i); const lead = raw.length - raw.trimStart().length; const text = raw.trim();
    const edge = (first && !text) || (i === line.length && !text);
    if (!edge) cells.push({ text, start: from + lead, end: from + lead + text.length });
    first = false; from = i + 1;
  }
  return cells;
}

const kindOfHead = (head: string): string => (/wi-?fi|network|wpa|wlan/i.test(head) ? 'wifi-key' : /private/i.test(head) ? 'private-key' : /key|token|secret/i.test(head) ? 'api-key' : 'password');

function labelled(text: string, out: Span[]): void {
  const push = (kind: string, rule: string, start: number, end: number): void => { out.push({ class: 'secret', kind, rule, start, end }); };
  const under = walker(text, (start, end, found) => (found === 'listed' ? push('listed', 'secret.listed', start, end) : push(found === 'code' ? 'access-code' : 'password', found === 'code' ? 'secret.code' : 'secret.labelled', start, end)));
  each(SURE_HEAD, text, (m) => {
    const head = m[1]!; const headEnd = m.index + m[0].length;
    if (/(?:«|\{\{|\$\{)[ \t]?$/.test(text.slice(Math.max(0, m.index - 3), m.index))) return;   // the reference to a stored secret (`{{secret:NAME}}`), not the secret
    const { at, separator, nextLine } = afterLabel(text, headEnd);
    if (separator === ';' && !/pass|pwd/i.test(head)) return;   // "API keys; see the other page" is punctuation
    // "Credentials:" alone over a list: certificates as much as passwords (only what a line names a user for is sure)
    if (separator && nextLine && /^credentials?$/i.test(head) && leadLabel(text.slice(text.lastIndexOf('\n', m.index) + 1, text.indexOf('\n', headEnd) < 0 ? text.length : text.indexOf('\n', headEnd))) === 'weak') { listValues(text, at, 'weak', under); return; }
    if (separator && nextLine && listValues(text, at, keyLabel(text.slice(text.lastIndexOf('\n', m.index) + 1, headEnd)) ? 'keys' : 'sure', under)) return;
    if (separator) {
      let from = at;
      // "Username/Password: admin / xyz": the second of the pair
      if (/(?:user(?:name)?|login)[ \t]{0,2}\/[ \t]{0,2}$/i.test(text.slice(Math.max(0, m.index - 16), m.index))) { const pair = /[^\s/|]{1,80}[ \t]{0,4}\/[ \t]{0,4}/y; pair.lastIndex = at; if (pair.exec(text)) from = pair.lastIndex; }
      const span = sureValue(text, from, separator, head, nextLine);
      if (span) {
        push(kindOfHead(head), 'secret.labelled', span[0], span[1]);
        // ... and whatever else on its line has a strong secret's shape: "password: V (new: W)"
        const rest = /[^\n]{0,400}?(?=\n| \||$)|[^\n]{0,400}/y; rest.lastIndex = span[1]; const more = rest.exec(text)![0];
        for (const p of strongPieces(more, /^[^ \t\r]*/.exec(more)![0].length)) push(kindOfHead(head), 'secret.labelled', span[1] + p.start, span[1] + p.end);
      }
    } else if (/pass/i.test(head)) {
      SPACED.lastIndex = headEnd; const s = SPACED.exec(text); if (!s) return;
      const v = s[1]!.replace(/[.:)\]}>”’*!?]+$/, ''); const start = headEnd + s[0].length - s[1]!.length;
      if (v.length >= 6 && ((/[A-Za-z]/.test(v) && /[\d!@#$%^&*+=~]/.test(v)) || /[a-z][A-Z]/.test(v)) && !/^\d+-?(?:day|digit|char|bit)/i.test(v) && !PLACEHOLDER_VALUE.test(v)) push('password', 'secret.labelled', start, start + v.length);
    }
  });
  // a pass code is a sure secret, also with nothing between it and its digits
  // A pattern is BUILT AND RUN only when the text holds a word that every match of it holds: compiling the large ones costs more than all the rest on a text they cannot match.
  const has = (re: RegExp): boolean => re.test(text);
  const passWord = has(/pass/i); const codeWord = has(/code|combination|combo|pins?(?![a-z])/i);
  if (passWord) each(PASS_CODE, text, (m) => { const { at } = afterLabel(text, m.index + m[0].length); CODE_VALUE.lastIndex = at; const v = CODE_VALUE.exec(text); if (v) push('password', 'secret.labelled', at + v[0].length - v[1]!.length, at + v[0].length); });
  for (const [kind, head, value, needs] of [...(codeWord ? [['access-code', codeHead(), CODE_VALUE, false] as const] : []), ...(has(/pin(?![a-z])/i) ? [['pin', PIN_HEAD, PIN_VALUE, true] as const] : [])]) each(head, text, (m) => {
    const { at, separator, nextLine } = afterLabel(text, m.index + m[0].length);
    if (needs && separator !== 'is' && separator !== ':' && separator !== '=') return;
    if (separator && nextLine && listValues(text, at, 'code', under)) return;
    value.lastIndex = at; const v = value.exec(text); if (!v) return;
    const end = at + v[0].length; push(kind, 'secret.code', end - v[1]!.length, end);
  });
  if (has(/code/i) && has(/enter|typ|key|punch/i)) each(enterCode(), text, (m) => { const [start, end] = groupSpan(m); push('access-code', 'secret.code', start, end); });
  if (has(/[:=]/)) each(COLON_CODE, text, (m) => { const { at, separator, nextLine } = afterLabel(text, m.index + m[0].length); if (separator !== ':' && separator !== '=') return; if (nextLine) return; CODE_VALUE.lastIndex = at; const v = CODE_VALUE.exec(text); if (v) push('access-code', 'secret.code', at + v[0].length - v[1]!.length, at + v[0].length); });
  if (codeWord && has(/\d{3}/)) each(codeFirst(), text, (m) => push('access-code', 'secret.code', m.index, m.index + m[1]!.length));
  if (passWord) each(VALUE_FIRST, text, (m) => { const v = m[1]!; if (/[A-Za-z]/.test(v) && /[\d!@#$%^&*+=~]/.test(v) && !BLANK.test(v) && !PLACEHOLDER_VALUE.test(v)) push('password', 'secret.labelled', m.index, m.index + v.length); });
  if (passWord || has(/kennwort/i)) each(HEAD_LINE, text, (m) => { const span = loneValue(text, m.index + m[0].length + 1); if (span) push('password', 'secret.labelled', span[0], span[1]); });
  if (has(/cred|log-?in/i)) each(PAIR, text, (m) => { if (/^[\x60[]/.test(m[2]!)) return; const v = m[2]!.replace(/[.:)\]"'*\x60]+$/, ''); if (!strongShape(v) && !/^(?:credentials?|creds)$/i.test(m[1]!)) return; if (prose().has(v.toLowerCase()) || BLANK.test(v) || PLACEHOLDER_VALUE.test(v)) return; const start = m.index + m[0].length - m[2]!.length; push('password', 'secret.labelled', start, start + v.length); });
  if (passWord || has(/pw/i)) each(SHORT_HEAD, text, (m) => { const v = m[1]!.replace(/[.:)\]*\x60]+$/, ''); if (v.length < 6 || !/[A-Za-z]/.test(v) || !/[\d!@#$%^&*+=~]/.test(v) || BLANK.test(v) || PLACEHOLDER_VALUE.test(v)) return; const start = m.index + m[0].length - m[1]!.length; push('password', 'secret.labelled', start, start + v.length); });
  if (has(/SECRET|PASSWORD|PASSWD|TOKEN|_KEY/)) each(ENV_NAME, text, (m) => { const name = m[1]!; const v = m[2]!.replace(/[.)\]}>]+$/, ''); if (BLANK.test(v) || PLACEHOLDER_VALUE.test(v) || VARIABLE_NAME.test(v) || CODE_TEXT.test(v) || prose().has(v.toLowerCase())) return; if (!(/PASSWORD|PASSWD/.test(name) || (/[A-Za-z]/.test(v) && (strongShape(v) || v.length >= 16)))) return; const start = m.index + m[0].length - m[2]!.length; push('password', 'secret.labelled', start, start + v.length); });
  if (has(/cookie/i)) each(COOKIE, text, (m) => { const whole = m[1]!; const base = m.index + m[0].length - whole.length; const pair = /([A-Za-z0-9_.-]{1,60})=([^;\s"']{6,})/g; for (let p = pair.exec(whole); p; p = pair.exec(whole)) if (!/^(?:path|domain|expires|max-age|samesite)$/i.test(p[1]!) && !BLANK.test(p[2]!) && !PLACEHOLDER_VALUE.test(p[2]!)) push('token', 'secret.auth-header', base + p.index + p[1]!.length + 1, base + p.index + p[0].length); });
  const commands: Array<[RegExp, boolean]> = [[MARKUP, has(/<\//)], [OPTION, has(/--/)], [MYSQL_P, has(/mysql/)], [CURL_U, has(/curl/)], [SSHPASS, has(/sshpass|docker/)], [NET_USE_BEFORE, has(/\/user:/i)], [NET_USE_AFTER, has(/\/user:/i)]];
  for (const [re, may] of commands) if (may) each(re, text, (m) => {
    const group = re === MARKUP ? 2 : 1; const v = m[group]!.replace(/[.,:)\]]+$/, '');
    if (BLANK.test(v) || PLACEHOLDER_VALUE.test(v) || CODE_TEXT.test(v) || prose().has(v.toLowerCase())) return;
    const start = re === MARKUP ? m.index + m[0].lastIndexOf('</') - m[group]!.length : re === NET_USE_BEFORE ? m.index + m[0].lastIndexOf(m[group]!) : m.index + m[0].length - m[group]!.length;
    push('password', 'secret.labelled', start, start + v.length);
  });
  // every line that stands as a label over the lines below it: "Passwords for the north hall:", "## Door codes"
  if (has(/pass|pwd|secret|token|cred|key|code|pin|combination|kennwort|contrase|clave|certif|qualif|log-?in/i)) each(LABEL_LINE, text, (m) => {
    const line = m[0].replace(/\r$/, ''); const heading = /^[ \t]{0,3}#{1,6}[ \t]+/.exec(line); const tier = heading ? headingLabel(line.slice(heading[0].length).replace(/[ \t#]+$/, '')) : leadLabel(line);
    if (tier === 'sure' || tier === 'code' || tier === 'weak' || tier === 'listed') under(m.index + m[0].length + 1, tier === 'sure' && keyLabel(heading ? line.slice(heading[0].length) : line) ? 'keys' : tier, heading ? heading[0].trim().length : 0);
  });
  if (has(/^[ \t]{0,3}(?:={3,}|-{3,})[ \t]*\r?$/m)) each(SETEXT_HEADING, text, (m) => { const depth = setextDepth(m[1]!, m[2]!); const tier = depth ? headingLabel(m[1]!.trim()) : undefined; if (tier) under(m.index + m[0].length + 1, tier === 'sure' && keyLabel(m[1]!.trim()) ? 'keys' : tier, depth); });
  secretRows(text, out);
}

// ---- declared headers -------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface HeaderClass { class: DataClass; kind: string; rule: string }
/** Personal headers, as they are compared (lower case, no trailing colon or full stop). */
const personalHeaders = lazy((): ReadonlyMap<string, string> => new Map(Object.entries({
  'ssn': 'us-ssn', 'social security number': 'us-ssn', 'passport number': 'passport', 'passport no': 'passport', 'national insurance number': 'national-id', 'national id': 'national-id',
  'date of birth': 'date-of-birth', 'dob': 'date-of-birth', 'birth date': 'date-of-birth', 'birthday': 'date-of-birth', 'address': 'home-address', 'home address': 'home-address',
  'phone': 'phone', 'phone number': 'phone', 'telephone': 'phone', 'tel': 'phone', 'contact number': 'phone', 'cell phone': 'phone', 'mobile': 'phone', 'mobile number': 'phone', 'home phone': 'phone',
  'email': 'email', 'e-mail': 'email', 'personal email': 'email', 'private email': 'email',
})));
const SURE_HEADER = /(?:pass[ _-]?words?|passwd|pwd|pass[ _-]?phrases?|pass[ _-]?codes?|secret|token|api[ _-]?keys?|private[ _-]?keys?|secret(?:[ _-]?access)?[ _-]?keys?|(?:network|wi-?fi|wpa2?|wlan)[ _-]keys?|credentials?)$/;
const codeHeader = lazy(() => new RegExp(String.raw`(?:^|[ _-])${ACCESS_WORD}[ _-](?:key[ -]?code|code|combination|combo|pin)s?$`));
/** What a column header, a key of a key/value row or a metadata field's name or label says about the values under it; undefined = nothing. "Code" and "Key" alone are part codes. */
export function headerClass(header: string): HeaderClass | undefined {
  if (!header || header.length > 120) return undefined;
  const personal = personalHeaders().get(header); if (personal) return { class: 'personal', kind: personal, rule: 'structure.column' };
  if (header === 'combination' || header === 'safe combination') return { class: 'secret', kind: 'combination', rule: 'structure.column' };
  // "Password / PIN": one sure word makes the column sure
  const parts = header.split('/').map((x) => x.trim()).filter(Boolean);
  const sure = parts.find((x) => SURE_HEADER.test(x)); if (sure) return { class: 'secret', kind: kindOfHead(sure), rule: 'structure.column' };
  if (parts.some((x) => x === 'pin' || x === 'pin code' || x === 'pin number')) return { class: 'secret', kind: 'pin', rule: 'secret.code' };
  if (parts.some((x) => codeHeader().test(x))) return { class: 'secret', kind: 'access-code', rule: 'secret.code' };
  return undefined;
}
/** Is a cell under a secret header something other than a value: a placeholder, the NAME of a variable, a path, or, in the row of a variable's name, words about it ("Claude (Anthropic)")? */
export function notAValue(cell: string, header: string): boolean {
  if (PLACEHOLDER_VALUE.test(cell) || /^[`"']?(?:\{\{|\$[({]|<)/.test(cell) || VARIABLE_NAME.test(cell) || /^`?[.~]?\/[\w.\/-]*`?$|^`\.[\w.\/-]+\/`$/.test(cell)) return true;
  // `| OPENAI_API_KEY | OpenAI (GPT) |`: in the row of a variable's name, words and short plain names are what it is for
  return /[a-z0-9]_[a-z0-9]/.test(header) && (/\S\s+\S/.test(cell) || (cell.length < 16 && !/[\d!@#$%^&*+=]/.test(cell)));
}
/** A header as it is compared: no markdown emphasis, no trailing `(...)`, colon or full stop, lower case, single spaces. A very long text is not a header. */
export const normalizeHeader = (h: string): string => (h.length > 200 ? '' : h.replace(/\\\|/g, '|').replace(/[*_\x60](?![A-Za-z0-9])|(?<![A-Za-z0-9])[*_\x60]/g, '').replace(/\([^)]*\)\s*$/, '').replace(/[:.\s]+$/, '').replace(/\s+/g, ' ').trim().toLowerCase());

export function luhnOk(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) { let d = digits.charCodeAt(digits.length - 1 - i) - 48; if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; } sum += d; }
  return sum % 10 === 0;
}
const CARD_PREFIX = /^(?:4(?:\d{12}|\d{15}|\d{18})|(?:5[1-5]\d{14})|(?:2(?:22[1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)\d{12})|3[47]\d{13}|3(?:0[0-5]|[68]\d)\d{11}|6(?:011|5\d\d)\d{12})$/;
/** An unbroken run, or groups with ONE kind of separator. Never directly after a decimal point, a letter or a digit. */
const CARD = /(?<![A-Za-z0-9_])(?<![\d][.,])(?<!\.)(\d{13,19}|\d{4}([ -])\d{4}\2\d{4}\2\d{1,4}(?:\2\d{3})?|3[47]\d{2}([ -])\d{6}\3\d{5})(?![A-Za-z0-9_])(?![.,]\d)/;

/** A PAYMENT label: without one before it (or over its column) a number is not taken for a card, grouped or not. Job, work, task, circuit, route and time cards are not payment cards. */
const CARD_LABEL = /(?<![A-Za-z0-9_])(?:(?:credit|debit|payment|bank|company|corporate|purchasing|fuel|charge|prepaid)[ -]?cards?|visa|master[ -]?cards?|amex|american express|card[ -]?holder|(?<!(?:job|work|task|circuit|route|time)[ -])card[ -]?(?:number|no\.?)|PAN(?=[ \t"'*_\x60]{0,4}[:=|])|(?:refund(?:ed|s)?|paid|pay(?:ment)?s?|charged?|billed)(?![a-z])[^.\n|]{0,20}?(?<![a-z])(?:to|by|with|on|from) (?:the |a |your |my |our )?card)(?![A-Za-z0-9_])/i;
/** A word between the card label and the number that says the number is something else ("card reader, serial no. ..."). */
const NOT_A_CARD = /(?<![A-Za-z0-9])(?:serial|s\/n|lot|batch|part)(?![A-Za-z0-9])/i;
/** The column headers under which a number is read as a card. */
export const cardHeaders = lazy((): ReadonlySet<string> => new Set(['card no', 'card number', 'credit card', 'credit card no', 'credit card number', 'debit card', 'debit card no', 'debit card number', 'payment card', 'payment card number', 'bank card', 'bank card number', 'visa', 'mastercard', 'amex', 'american express', 'pan']));
/** The first index of `list` (ascending) whose value is greater than `at`. */
export function after(list: readonly number[], at: number): number { let lo = 0; let hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid]! > at) hi = mid; else lo = mid + 1; } return lo; }
/** Does a payment label stand within 40 characters before a place, on its line (in a table row: anywhere earlier in the row)? The labels, the other words and the line starts of the text are found once. */
function cardLabels(text: string): (at: number) => boolean {
  const labels: number[] = []; const others: number[] = []; const lines: number[] = [0];
  each(CARD_LABEL, text, (m) => labels.push(m.index + m[0].length)); each(NOT_A_CARD, text, (m) => others.push(m.index));
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lines.push(i + 1);
  const rows = new Map<number, boolean>();
  return (at) => {
    const end = labels[after(labels, at) - 1]; if (end === undefined) return false;
    const line = lines[after(lines, at) - 1]!; if (end <= line) return false;
    let row = rows.get(line); if (row === undefined) { let i = line; while (text[i] === ' ' || text[i] === '\t') i++; rows.set(line, (row = text[i] === '|')); }
    if (!row && at - end > 40) return false;
    const other = others[after(others, end - 1)]; return other === undefined || other >= at;
  };
}

/** Countries and the length of their IBAN. */
const IBAN_LENGTH: Record<string, number> = { AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SE: 24, SI: 19, SK: 24, SM: 27, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20 };
export function ibanOk(compact: string): boolean {
  if (IBAN_LENGTH[compact.slice(0, 2)] !== compact.length) return false;
  let rem = 0;
  for (const ch of compact.slice(4) + compact.slice(0, 4)) { const v = parseInt(ch, 36); if (Number.isNaN(v)) return false; rem = (v > 9 ? rem * 100 + v : rem * 10 + v) % 97; }
  return rem === 1;
}
const IBAN = /(?<![A-Za-z0-9_])[A-Z]{2}\d{2}(?: ?[A-Z0-9]){10,30}/;

/** The dash form, near a label (a part number can have the same 3-2-4 shape). */
const SSN = /(?<![A-Za-z0-9-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![A-Za-z0-9-]|\.\d)/;
const SSN_LABEL = /(?:\bSSN\b|\bS\.S\.N\.?|social[ -]security|\bsoc\.? sec\.?|taxpayer (?:id|identification)|\bITIN\b)/i;

/** A passport or national id only as label PLUS value: the bare word masks nothing. */
const GOV_ID = /(?<![A-Za-z])(?:(passport)|(?:national (?:insurance|identity|id)(?: card)?|NI (?=number|no\b)|driver'?s? licen[cs]e|driving licen[cs]e))(?:[ \t]{0,3}(?:number|no\.?|#|id))?["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*:?|:|=|#|(?<=(?:number|no\.|#)[ \t]{0,4}))[ \t]{0,8}\*{0,2}((?=(?:[A-Z ]{0,6}\d){4})[A-Z0-9](?:[A-Z0-9 -]{4,18})[A-Z0-9])(?![A-Za-z0-9])/i;

const EMAIL = /(?<![A-Za-z0-9._%+/:-])[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.){1,6}(?!(?:png|jpe?g|gif|svg|webp|bmp|ico)(?![A-Za-z]))[A-Za-z]{2,24}(?![A-Za-z0-9-])(?!:[A-Za-z0-9_~.])/;
const MAILTO = /\bmailto:([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24})/i;

/** A number after a telephone label. `home` and `cell` are everyday words, so they need a colon. */
const PHONE_LABELLED = /(?<![A-Za-z])(?:(?:tel(?:ephone)?|phone|mobile|fax|whatsapp|cell ?phone)\b\.?(?:[ \t]{0,3}(?:number|no\.?|#))?["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*)?[:=]?|(?:home|cell)\b(?:[ \t]{0,3}(?:number|no\.?))?["'”*_\x60]{0,3}[ \t]{0,2}[:=])[ \t]{0,8}\*{0,2}((?:\+[ \t]?)?(?:\(\d{1,5}\)|\d)(?:[ .\-/]{0,2}(?:\(\d{1,5}\)|\d)){5,16})(?![A-Za-z0-9])/i;
/** An international number: `+`, a country code of 1 to 3 digits that does not start with 0 and is set apart, then more digits; or `+` and 8 to 15 digits unbroken. "+1500 2000 3000" is a figure. */
const PHONE_INTL = /(?<![A-Za-z0-9_.+±/=-])\+(?:[1-9]\d{0,2}(?:[ .-]|(?=\())(?:\(\d{1,4}\)[ .-]?)?\d(?:[ .-]?\d){3,13}|[1-9]\d{7,14})(?![A-Za-z0-9]|[.,]\d)/;
/** What follows a figure and not a telephone number. */
const UNIT = /^[ \t]*(?:%|°|(?:kg|mm|cm|µm|Nm|kN|kW|MW|rpm|Hz|kHz|bar|mbar|psi|Pa|kPa|MPa|GPa|ms|ppm|ml|mA|kV|mV|counts?|pulses?|steps?|units?|m|t|g|s|l|L|N|J|K|V|A|W)(?![A-Za-z/]))/;
/** A home address after its label. */
const HOME_ADDRESS = /(?<![A-Za-z])(?:home|postal|residential|private) address["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*:?|:|=)[ \t]{0,8}\*{0,2}((?=[^\n|]{0,80}\d)(?=[^\n|]{0,80}[A-Za-z])[^\n|;]{5,100}[^\n|;.,*\s])/i;

const MONTH = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)`;
/** A date only after a birth label: other dates are revision dates. */
const dob = lazy(() => new RegExp(String.raw`(?<![A-Za-z])(?:date of birth|birth[ -]?date|birthday|d\.o\.b\.?|DOB|born(?: on)?)["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*|[:=\-–][ \t]*)?\*{0,2}[ \t]{0,4}(\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?[ -]${MONTH}[ ,-]+\d{4}|${MONTH}[ ]\d{1,2}(?:st|nd|rd|th)?,?[ ]\d{4})(?![A-Za-z0-9])`, 'i'));

const OCTET = String.raw`(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)`;
const IPV4 = String.raw`(?:${OCTET}\.){3}${OCTET}`;
const ipLabelled = lazy(() => new RegExp(String.raw`(?<![A-Za-z])(?:IP(?:v4)?(?:[ -]?(?:address|addr\.?))?|server address|gateway|DNS server)["'”*_\x60]{0,3}[ \t]{0,4}(?:\bis\b[ \t]*|[:=][ \t]*)?\*{0,2}(${IPV4})(?![\d]|\.\d)`, 'i'));
const ipPort = lazy(() => new RegExp(String.raw`(?<![\d.])(${IPV4}):\d{2,5}(?![\d])`));
const IPV6_LABELLED = /(?<![A-Za-z])IP(?:v6)?(?:[ -]?(?:address|addr\.?))?[ \t]{0,4}(?:\bis\b[ \t]*|[:=][ \t]*)((?:[0-9a-fA-F]{1,4}:){2,7}(?::|[0-9a-fA-F]{1,4})(?::[0-9a-fA-F]{1,4}){0,6})(?![0-9a-fA-F:])/i;
/** Addresses that name no particular machine. */
const NOBODY_IP = /^(?:127\.|0\.|255\.)/;

export interface Allow { mailDomains?: readonly string[]; roleMailboxes?: readonly string[]; departmentNumbers?: readonly string[]; phrases?: readonly string[] }
const digitsOf = (s: string): string => s.replace(/\D/g, '');

function personal(text: string, allow: Allow, out: Span[], inCardColumn: (start: number, end: number) => boolean): void {
  let labelledCard: ((at: number) => boolean) | undefined;
  const push = (kind: string, rule: string, start: number, end: number): void => { out.push({ class: 'personal', kind, rule, start, end }); };
  const digit = /\d/.test(text);
  if (digit && /(?:\d[ -]?){12}\d/.test(text)) each(CARD, text, (m) => {
    const d = m[1]!.replace(/[ -]/g, ''); if (!CARD_PREFIX.test(d) || !luhnOk(d)) return; const end = m.index + m[0].length;
    if (inCardColumn(m.index, end) || (labelledCard ??= cardLabels(text))(m.index)) push('card', 'personal.card', m.index, end);
  });
  if (/[A-Z]{2}\d{2}/.test(text)) each(IBAN, text, (m) => {
    const compact = m[0].replace(/ /g, ''); const want = IBAN_LENGTH[compact.slice(0, 2)]; if (!want || compact.length < want) return;
    let n = 0; let end = 0; for (; end < m[0].length && n < want; end++) if (m[0][end] !== ' ') n++;   // the number ends at the country's length: a following upper-case word is not part of it
    const after = text[m.index + end]; if (after !== undefined && /[A-Za-z0-9]/.test(after)) return;
    if (ibanOk(compact.slice(0, want))) push('iban', 'personal.iban', m.index, m.index + end);
  });
  if (digit && /\d{3}-\d{2}-\d{4}/.test(text)) each(SSN, text, (m) => { const near = text.slice(Math.max(0, m.index - 60), m.index); if (SSN_LABEL.test(near.slice(near.lastIndexOf('\n') + 1))) push('us-ssn', 'personal.us-ssn', m.index, m.index + m[0].length); });
  if (digit && /passport|national|ni |driv/i.test(text)) each(GOV_ID, text, (m) => { const [start, end] = groupSpan(m, 2); push(m[1] ? 'passport' : 'national-id', m[1] ? 'personal.passport' : 'personal.national-id', start, end); });
  const domains = (allow.mailDomains ?? []).map((d) => d.toLowerCase().replace(/^@/, '')); const boxes = new Set((allow.roleMailboxes ?? []).map((b) => b.toLowerCase()));
  const mail = (value: string, start: number): void => {
    const v = value.toLowerCase(); const domain = v.slice(v.lastIndexOf('@') + 1);
    if (boxes.has(v) || domains.some((d) => domain === d || domain.endsWith('.' + d))) return;
    push('email', 'personal.email', start, start + value.length);
  };
  if (text.includes('@')) { each(EMAIL, text, (m) => mail(m[0], m.index)); each(MAILTO, text, (m) => { const [start] = groupSpan(m); mail(m[1]!, start); }); }
  const numbers = new Set((allow.departmentNumbers ?? []).map(digitsOf));
  const phone = (value: string, start: number): void => {
    const d = digitsOf(value); if (d.length < 7 || d.length > 15 || numbers.has(d)) return;
    if (!/^[0+(]/.test(value) && !/[ .\-/]/.test(value)) return;   // a bare run of digits that does not start like a telephone number
    if (UNIT.test(text.slice(start + value.length, start + value.length + 9))) return;   // a rating or a figure
    if (value.startsWith('+') && d.length < 8) return;
    push('phone', 'personal.phone', start, start + value.length); };
  if (digit && /tel|phone|mobile|fax|whatsapp|home|cell/i.test(text)) each(PHONE_LABELLED, text, (m) => {
    // "Cell:" and "Home:" are everyday words: the value must have the shape of a telephone number
    if (/^(?:cell|home)(?![ -]?phone)/i.test(m[0]) && !/^[+(0]/.test(m[1]!) && !/(?:^|\D)\d{4,}$/.test(m[1]!)) return;
    const [start] = groupSpan(m); phone(m[1]!, start); });
  if (digit && text.includes('+')) each(PHONE_INTL, text, (m) => phone(m[0], m.index));
  if (digit && /birth|born|d\.o\.b|dob/i.test(text)) each(dob(), text, (m) => {
    const near = text.slice(Math.max(0, m.index - 30), m.index);
    if (/^born/i.test(m[0]) && /(?:batch|lot|unit|part|order|tool|job|project|program)[^.\n]{0,16}$/i.test(near)) return;   // "the batch was born on ..."
    const [start, end] = groupSpan(m); push('date-of-birth', 'personal.dob', start, end); });
  if (/address/i.test(text)) each(HOME_ADDRESS, text, (m) => { const [start, end] = groupSpan(m); push('home-address', 'personal.address', start, end); });
  if (/ip/i.test(text) || /gateway|server/i.test(text)) for (const re of [ipLabelled(), IPV6_LABELLED]) each(re, text, (m) => { if (NOBODY_IP.test(m[1]!)) return; const [start, end] = groupSpan(m); push('ip-address', 'personal.ip', start, end); });
  if (digit && /\d\.\d{1,3}:\d/.test(text)) each(ipPort(), text, (m) => { if (NOBODY_IP.test(m[1]!)) return; push('ip-address', 'personal.ip', m.index, m.index + m[1]!.length); });
}

/** Texts longer than this are scanned for labels and personal details in windows, cut at a line where one is near, each starting `OVERLAP` before the end of the one before it. */
const WINDOW = 65_536; const OVERLAP = 2_048;
function windowed(text: string, scanOne: (piece: string, offset: number) => Span[], out: Span[]): void {
  for (let from = 0; ;) {
    let to = from + WINDOW;
    if (to < text.length) { const nl = text.slice(to - OVERLAP, to).lastIndexOf('\n'); if (nl >= 0) to = to - OVERLAP + nl + 1; } else to = text.length;
    for (const s of scanOne(from === 0 && to === text.length ? text : text.slice(from, to), from)) out.push(from ? { ...s, start: s.start + from, end: s.end + from } : s);
    if (to >= text.length) return;
    const back = to - OVERLAP; const nl = text.slice(back - OVERLAP, back).lastIndexOf('\n'); from = nl >= 0 ? back - OVERLAP + nl + 1 : back;
  }
}

/** Every pattern finding in a text. Overlaps are the caller's to merge. Every rule costs what the length of the text costs. */
export function patternSpans(text: string, allow: Allow = {}, inCardColumn: (start: number, end: number) => boolean = () => false): Span[] {
  const out: Span[] = [];
  if (text.includes('-----')) privateKeys(text, out);
  keyMaterial(text, out);
  if (/sk[-_]|SK[0-9a-f]|rk_|gh[a-z]?_|github_pat_|hf_|AIza|AQ\.|xai-|gsk_|nar(?:job)?_|ncx_|ncsb_|nrl_|nb_|xox|AKIA|ASIA|eyJ|npm_|hooks\.slack|AccountKey=|whsec_|SG\.|glpat-|ya29\.|shp(?:at|ss|ca|pa)_|\.[A-Za-z0-9_-]{6}\.|:AA|pypi-|dop_v1_|r8_|pplx-|AGE-|key-|webhook/.test(text)) shapedKeys(text, out);
  if (text.includes('sig=')) each(SAS_SIG, text, (m) => { const [start, end] = groupSpan(m); out.push({ class: 'secret', kind: 'token', rule: 'secret.key-shape', start, end }); });
  if (text.includes('://') && text.includes('@')) each(URL_PASSWORD, text, (m) => { const [start, end] = groupSpan(m, 1, 1); if (!/^\$\{?|^\*+$|^<|^\[SECRET/.test(m[1]!) && !PLACEHOLDER_VALUE.test(m[1]!)) out.push({ class: 'secret', kind: 'password', rule: 'secret.url-password', start, end }); });
  if (text.length >= 36 && /token|bearer|secret|key/i.test(text)) bareTokens(text, out);
  if (/authorization|bearer|x-/i.test(text)) for (const re of [AUTH_HEADER, BASIC_HEADER, KEY_HEADER, BEARER]) each(re, text, (m) => { const [start, end] = groupSpan(m); out.push({ class: 'secret', kind: 'token', rule: 'secret.auth-header', start, end }); });
  windowed(text, (piece, offset) => {
    const found: Span[] = [];
    if (/pass|pwd|pw|key|secret|token|code|combo|combination|pin|cred|certif|qualif|log-?in|cookie|docker|net[ \t]+use|kennwort|contrase|clave|passe|curl|mysql|door|gate|alarm|safe|keypad|lockbox/i.test(piece)) labelled(piece, found);
    personal(piece, allow, found, (start, end) => inCardColumn(start + offset, end + offset));
    return found;
  }, out);
  return out;
}
