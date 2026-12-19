// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A guard on the tests themselves: no test of this package may listen on anything but 127.0.0.1 (a machine that maps listening ports to the outside would publish it). It reads the test sources and fails on a `listen` call without the loopback host,
// on a server created for a non-loopback `host` that is then listened on, and on a real `serve --host <another address>` process: such an address is checked only through the pure `hostPolicy` function, `serve --dry-run`, and the refusal that comes before any bind (no key).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : files(path.join(dir, e.name))) : /\.(ts|mjs|js)$/.test(e.name) ? [path.join(dir, e.name)] : []));
const self = fileURLToPath(import.meta.url);
const sources = files(testsDir).filter((f) => f !== self).map((f) => ({ file: path.relative(testsDir, f), text: fs.readFileSync(f, 'utf8') }));

/** the `.listen(` calls of a source text that do not name the loopback host (`srv.listen()` is our own server, which the fixture starts with host 127.0.0.1) */
function badListens(text: string): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(/(\w*)\.listen\(([^\n]{0,160})/g)) { const args = m[2]!; if (args.startsWith(')') ? m[1] === 'srv' : args.includes("'127.0.0.1'")) continue; bad.push(`.listen(${args.slice(0, 60)}`); }
  return bad;
}

describe('no test binds a non-loopback address', () => {
  it('the guard sees the test sources', () => { expect(sources.length).toBeGreaterThan(40); expect(sources.some((s) => /\.listen\(/.test(s.text))).toBe(true); });
  it('every `.listen(` call names 127.0.0.1 (the only other one is the HTTP server\'s own `srv.listen()`, whose fixture passes host 127.0.0.1)', () => {
    expect(sources.flatMap((s) => badListens(s.text).map((b) => `${s.file}: ${b}`))).toEqual([]);
  });
  it('the guard itself catches a listen without the loopback host, with a wildcard host, and with no host', () => {
    expect(badListens("server.listen(0, () => r());")).toHaveLength(1); expect(badListens("server.listen(8080, '0.0.0.0', r);")).toHaveLength(1); expect(badListens("net.createServer().listen(0);")).toHaveLength(1); expect(badListens("x.listen({ port: 0 }, r)")).toHaveLength(1);
    expect(badListens("server.listen(0, '127.0.0.1', r); const at = await srv.listen();")).toEqual([]);
  });
  it('the only test helper that starts our server passes host 127.0.0.1', () => {
    const fixture = sources.find((s) => s.file === path.join('http', 'fixture.ts'))!; expect(fixture.text).toMatch(/createHttpServer\(\{ host: '127\.0\.0\.1'/);
    for (const s of sources.filter((x) => /createHttpServer\(/.test(x.text) && x.file !== path.join('http', 'fixture.ts'))) for (const m of s.text.matchAll(/createHttpServer\(\{ host: '([^']+)'/g)) if (m[1] !== '127.0.0.1') expect(s.text, `${s.file}: a server named for ${m[1]} must be listened on through its underlying Node server, on 127.0.0.1`).toMatch(/server\.listen\(0, '127\.0\.0\.1'/);
  });
  it('a real `serve --host <another address>` is only ever a dry run or the refusal before any bind (no key)', () => {
    const bad: string[] = [];
    for (const s of sources) for (const line of s.text.split('\n')) for (const m of line.matchAll(/'--host', '([^']+)'/g)) { const h = m[1]!; if (/^(127\.\d+\.\d+\.\d+|localhost|::1|\[::1\])$/.test(h)) continue; if (!/--dry-run|, e0\)|hostPolicy/.test(line)) bad.push(`${s.file}: --host ${h}`); }
    expect(bad).toEqual([]);
  });
});
