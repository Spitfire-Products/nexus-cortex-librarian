// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** The `vision` block (opt-in, OFF unless `enabled` is true): a PDF page with no text layer (a scan) is drawn to a picture and sent to ONE OpenAI-compatible chat endpoint that takes an image (a small OCR vision model on a local server is the intended use);
 *  the text that comes back is indexed with the page marker `<!-- p:N ocr -->`, so a passage read this way is cited `Manual.pdf, p.7 (OCR)` (README: "Reading scanned pages (optional)"). This file is only the settings: what a configuration file may hold,
 *  how a library's block lays over the top-level one (field by field), and the resolved form the phase uses, including the PRIVACY RULES. Pure: no file is touched, nothing is sent.
 *
 *  Unlike the other blocks, ANY mistake in this one (an unknown key, a wrong type, a missing endpoint) makes the block `invalid` and nothing is sent: a typo such as `"sensitve": true` must never fall back to a default that lets a page leave the machine.
 *  PRIVACY: `private` (default true) means the endpoint host must be this machine or a private network; a library that is `sensitive` (its own flag, or `vision.sensitive`) may never use any other host, whatever `private` says. A public host needs
 *  https, `private: false` and a library that is not sensitive. A violation is a REFUSAL: the sentence names the host, and nothing is sent. */
import { createHash } from 'node:crypto';
import type { CorpusConfig, LibrarianConfig } from './config.js';

export const VISION_DEFAULTS = { maxPages: 40, maxPagesPerRun: 200, timeoutSec: 90, dpi: 150, concurrency: 1, maxPixels: 4000, imageFirst: true } as const;
/** Bump when what a stored page means changes (the way a page is drawn or the reply is read): every stored page is then read again. */
export const PAGE_READ_FORMAT_VERSION = 2;   // 2 (0.7.1): the picture is sent before the prompt by default, and the picture's longest side is capped (`maxPixels`): both are in the key, so a page read under 0.7.0 is read again
/** The prompt used when the block names none: a plain transcription, with `[?]` for a word the reader cannot make out. A specialist model with a native prompt sets its own. */
export const DEFAULT_VISION_PROMPT = 'Transcribe this page exactly as written, in reading order, as plain text. Do not summarise, translate, correct or add anything. Mark a word you cannot read with [?]. If the page has no writing on it, reply with nothing.';

export interface VisionConfig {
  /** false (default): nothing is read or sent */ enabled?: boolean;
  /** an OpenAI-compatible chat-completions server that accepts an image, for example a local llama.cpp server: `http://127.0.0.1:8080/v1` (the path `/chat/completions` is added; a URL that already ends with it is used as it is) */ endpoint?: string;
  /** the model name sent in the request */ model?: string;
  /** the NAME of the environment variable that holds the key (never the key itself) */ apiKeyEnv?: string;
  /** true (default): the endpoint host must be this machine or a private network */ private?: boolean;
  /** true: page images may only go to this machine or a private network, whatever `private` says (the library's own `sensitive` flag counts too) */ sensitive?: boolean;
  /** at most this many pages of ONE file are ever read (default 40); the rest stay unread and are reported */ maxPages?: number;
  /** at most this many pages are sent by one `index` / `refresh` (default 200); the rest wait for the next run */ maxPagesPerRun?: number;
  /** one request is stopped after this many seconds (default 90) */ timeoutSec?: number;
  /** the resolution a page is drawn at (default 150); the upper bound: `maxPixels` can only lower it for a large page */ dpi?: number;
  /** the longest side of a drawn page in pixels (default 4000): a page that would be larger at `dpi` is drawn smaller, so a large sheet never makes a picture too big to send */ maxPixels?: number;
  /** true (default): the message holds the picture first and the prompt after it (a small OCR model reads better so); false: the prompt first. A changed order changes the answer, so it is part of the key of a stored page */ imageFirst?: boolean;
  /** the instruction sent with the picture (default: a plain transcription) */ prompt?: string;
  /** pages sent at the same time (default 1) */ concurrency?: number;
  /** set by the cleaner, never read from a file as such: what was wrong in the block */ _problems?: string[];
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const KNOWN = ['enabled', 'endpoint', 'model', 'apiKeyEnv', 'private', 'sensitive', 'maxPages', 'maxPagesPerRun', 'timeoutSec', 'dpi', 'maxPixels', 'imageFirst', 'prompt', 'concurrency', '_problems'] as const;
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** A `vision` value from a configuration file: `false` (off for this library), or a block. Mistakes are collected in `_problems`; a bad value is dropped (and the block is then invalid, see above). */
export function cleanVisionBlock(raw: unknown): VisionConfig | false | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (raw === false) return false;
  if (!isObj(raw)) return { _problems: ['"vision" must be an object (or false): { "enabled": true, "endpoint": "http://127.0.0.1:8080/v1", "model": "..." }'] };
  const problems: string[] = Array.isArray(raw['_problems']) ? (raw['_problems'] as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  const out: VisionConfig = {}; const known = new Set<string>(KNOWN);
  for (const k of Object.keys(raw)) if (!known.has(k)) problems.push(`unknown key "${k.slice(0, 40)}" in the vision block`);
  const bool = (k: 'enabled' | 'private' | 'sensitive' | 'imageFirst'): void => { const v = raw[k]; if (v === undefined) return; if (typeof v === 'boolean') out[k] = v; else problems.push(`"${k}" must be true or false`); };
  bool('enabled'); bool('private'); bool('sensitive'); bool('imageFirst');
  const str = (k: 'endpoint' | 'model', max: number): void => { const v = raw[k]; if (v === undefined) return; if (typeof v === 'string' && v.trim() && v.length <= max) out[k] = v.trim(); else problems.push(`"${k}" must be a non-empty text of at most ${max} characters`); };
  str('endpoint', 500); str('model', 200);
  if (raw['apiKeyEnv'] !== undefined) { const v = raw['apiKeyEnv']; if (typeof v === 'string' && ENV_NAME.test(v)) out.apiKeyEnv = v; else problems.push('"apiKeyEnv" must be the NAME of an environment variable (the key itself must never be written in a configuration file)'); }
  const int = (k: 'maxPages' | 'maxPagesPerRun' | 'dpi' | 'maxPixels' | 'concurrency', lo: number, hi: number): void => { const v = raw[k]; if (v === undefined) return; if (isInt(v, lo, hi)) out[k] = v; else problems.push(`"${k}" must be a whole number from ${lo} to ${hi}`); };
  int('maxPages', 1, 10000); int('maxPagesPerRun', 1, 100000); int('dpi', 72, 600); int('maxPixels', 500, 20000); int('concurrency', 1, 8);
  if (raw['timeoutSec'] !== undefined) { const v = raw['timeoutSec']; if (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 3600) out.timeoutSec = v; else problems.push('"timeoutSec" must be a number from 1 to 3600'); }
  if (raw['prompt'] !== undefined) { const v = raw['prompt']; if (typeof v === 'string' && v.trim() && v.length <= 4000) out.prompt = v; else problems.push('"prompt" must be a non-empty text of at most 4000 characters'); }
  if (problems.length) out._problems = [...new Set(problems)];
  return out;
}

/** A library's block laid over the top-level one, field by field (the library's own value wins; a top-level `false` means nothing). */
export function mergeVisionBlocks(base: VisionConfig | false | undefined, over: VisionConfig | false | undefined): VisionConfig | undefined {
  const b = base === false ? undefined : base; if (over === false) return undefined; const o = over;
  if (!b && !o) return undefined;
  const problems = [...(b?._problems ?? []), ...(o?._problems ?? [])];
  const { _problems: _b, ...bb } = b ?? {}; const { _problems: _o, ...oo } = o ?? {}; void _b; void _o;
  return { ...bb, ...oo, ...(problems.length ? { _problems: [...new Set(problems)] } : {}) };
}

/** Is this host this machine or a private network? loopback (127/8, ::1, localhost), 10/8, 172.16/12, 192.168/16, fc00::/7, `*.local`, `*.internal`. A name is NOT looked up: only its spelling decides. Link-local addresses (169.254, where cloud metadata services sit) are not private here. */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, ''); if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h === '::1') return true;
  const v4 = (a: number, b: number): boolean => a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) { const o = m.slice(1).map(Number); return o.every((x) => x <= 255) && v4(o[0]!, o[1]!); }
  const dotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h); if (dotted) return isPrivateHost(dotted[1]!);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);   // (the URL parser writes ::ffff:127.0.0.1 as ::ffff:7f00:1)
  if (mapped) { const hi = parseInt(mapped[1]!, 16); const lo = parseInt(mapped[2]!, 16); return v4(hi >> 8, hi & 255) && lo >= 0; }
  return /^f[cd][0-9a-f]{2}:/.test(h);
}

export interface VisionSettings {
  /** the chat-completions URL pages are sent to */ chatUrl: string;
  /** the URL `doctor` asks (a GET that never carries a page) */ modelsUrl: string;
  /** the host name (no port), as in every message */ host: string;
  /** true = the host is this machine or a private network */ private: boolean;
  /** the `private` setting (default true) */ requirePrivate: boolean;
  /** the library is sensitive (its own flag or `vision.sensitive`) */ sensitive: boolean;
  model: string; apiKeyEnv?: string;
  maxPages: number; maxPagesPerRun: number; timeoutSec: number; dpi: number; maxPixels: number; imageFirst: boolean; concurrency: number;
  prompt: string; promptIsDefault: boolean;
  /** the first 16 hex digits of the SHA-256 of the prompt (part of the key of a stored page) */ promptHash: string;
}
export type ResolvedVision =
  | { kind: 'none' }
  /** a valid block with `enabled` false (or `"vision": false` on the library) */
  | { kind: 'off'; reason: string; host?: string; private?: boolean; model?: string }
  /** the block has mistakes: nothing is sent */
  | { kind: 'invalid'; reason: string; problems: string[] }
  /** the privacy rules refuse the endpoint: nothing is sent */
  | { kind: 'refused'; reason: string; host: string; private: boolean; model?: string }
  | { kind: 'on'; s: VisionSettings };

const sha16 = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16);

/** The settings that apply to one library: `none` when no `vision` block applies (the built-in docs never have one), else off / invalid / refused / on. */
export function resolveVision(cfg: Pick<LibrarianConfig, 'vision'>, corpus: Pick<CorpusConfig, 'vision' | 'builtin' | 'sensitive'>): ResolvedVision {
  if (corpus.builtin === true) return { kind: 'none' };
  const own = cleanVisionBlock(corpus.vision); const top = cleanVisionBlock(cfg.vision);
  if (own === false) return { kind: 'off', reason: 'switched off for this library ("vision": false)' };
  if (own === undefined && (top === undefined || top === false)) return { kind: 'none' };
  const m = mergeVisionBlocks(top, own) ?? {};
  if (m._problems?.length) return { kind: 'invalid', reason: m._problems.join('; '), problems: [...m._problems] };
  const enabled = m.enabled === true;
  const missing: string[] = []; if (enabled && !m.endpoint) missing.push('"endpoint" is required (for example http://127.0.0.1:8080/v1)'); if (enabled && !m.model) missing.push('"model" is required');
  if (missing.length) return { kind: 'invalid', reason: missing.join('; '), problems: missing };
  let url: URL | undefined;
  if (m.endpoint) {
    try { url = new URL(m.endpoint); } catch { const p = ['"endpoint" is not a valid URL']; return { kind: 'invalid', reason: p[0]!, problems: p }; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') { const p = ['"endpoint" must start with http:// or https://']; return { kind: 'invalid', reason: p[0]!, problems: p }; }
    if (url.username || url.password) { const p = ['"endpoint" must not contain a user name or password (put the key in an environment variable and name it in apiKeyEnv)']; return { kind: 'invalid', reason: p[0]!, problems: p }; }
  }
  if (!url) return { kind: 'off', reason: 'vision.enabled is not true', ...(m.model ? { model: m.model } : {}) };
  const host = url.hostname.replace(/^\[|\]$/g, ''); const priv = isPrivateHost(host); const sensitive = corpus.sensitive === true || m.sensitive === true; const requirePrivate = m.private !== false;
  const refuse = (reason: string): ResolvedVision => ({ kind: 'refused', reason, host, private: priv, ...(m.model ? { model: m.model } : {}) });
  if (sensitive && !priv) return refuse(`this library is sensitive: page images may only go to a server on this machine or a private network, and ${host} is not one (no setting lifts this)`);
  if (requirePrivate && !priv) return refuse(`"private" is true (the default), so page images may only go to a server on this machine or a private network, and ${host} is not one; use a local or private-network server, or set "private": false for a library that is not sensitive`);
  if (!priv && url.protocol !== 'https:') return refuse(`${host} is a public host and the endpoint is http: a public host needs https`);
  if (!enabled) return { kind: 'off', reason: 'vision.enabled is not true', host, private: priv, ...(m.model ? { model: m.model } : {}) };
  const base = url.href.replace(/[?#].*$/, '').replace(/\/+$/, ''); const chat = /\/chat\/completions$/.test(base); const root = chat ? base.replace(/\/chat\/completions$/, '') : base;
  const prompt = m.prompt ?? DEFAULT_VISION_PROMPT;
  return { kind: 'on', s: {
    chatUrl: chat ? base : `${base}/chat/completions`, modelsUrl: `${root}/models`, host, private: priv, requirePrivate, sensitive, model: m.model!, ...(m.apiKeyEnv ? { apiKeyEnv: m.apiKeyEnv } : {}),
    maxPages: m.maxPages ?? VISION_DEFAULTS.maxPages, maxPagesPerRun: m.maxPagesPerRun ?? VISION_DEFAULTS.maxPagesPerRun, timeoutSec: m.timeoutSec ?? VISION_DEFAULTS.timeoutSec, dpi: m.dpi ?? VISION_DEFAULTS.dpi, maxPixels: m.maxPixels ?? VISION_DEFAULTS.maxPixels, imageFirst: m.imageFirst ?? VISION_DEFAULTS.imageFirst, concurrency: m.concurrency ?? VISION_DEFAULTS.concurrency,
    prompt, promptIsDefault: m.prompt === undefined, promptHash: sha16(prompt),
  } };
}

/** The key of a stored page: the model, the prompt, the resolution, the pixel cap, the order of picture and prompt, and the format of a stored page. A page stored under another key is read again. */
export const pageKeyOf = (s: Pick<VisionSettings, 'model' | 'promptHash' | 'dpi' | 'maxPixels' | 'imageFirst'>): string => sha16(`${s.model}\0${s.promptHash}\0${s.dpi}\0${s.maxPixels}\0${s.imageFirst ? 1 : 0}\0${PAGE_READ_FORMAT_VERSION}`);
