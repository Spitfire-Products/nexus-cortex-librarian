// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
/** `nexus-librarian serve` and `nexus-librarian key add | list | revoke` (loaded by cli.ts only when one of them is run, so every other command starts as fast as before). */
import { closeLocalEmbedders } from '../embed/localEmbedder.js';
import fs from 'node:fs';
import { loadConfig } from '../config.js';
import { addKey, keysFilePath, KeyStore, listKeys, revokeKey } from './keys.js';
import { createHttpServer, DEFAULT_LIMITS, DEFAULT_PORT, isLoopbackHost, parseAllowedHost, parseCorsOrigin } from './server.js';

export const SERVE_HELP = `nexus-librarian serve [--port N] [--host ADDRESS] [--cors-origin ORIGIN] [--log-queries] [--rate N] [--rate-address N] [--timeout SECONDS] [--max-connections N] [--allowed-host NAME] [--dry-run]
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
  --timeout SECONDS     answer 504 after this long (default ${DEFAULT_LIMITS.requestTimeoutMs / 1000}); a request not fully received by then is closed too
  --max-connections N   at most this many connections open at once; one more is closed at once (default ${DEFAULT_LIMITS.maxConnections}). Request headers must arrive within ${DEFAULT_LIMITS.headersTimeoutMs / 1000} seconds; an idle connection is closed after ${DEFAULT_LIMITS.keepAliveMs / 1000} seconds.
  Every request except GET / and GET /health needs "Authorization: Bearer <key>". The access log (one JSON line per request: time, key id, method, route, status, ms) goes to stderr.
key     add: makes a key for the named libraries and prints it ONCE (only a salted hash is kept, in ~/.cortex/librarian-keys.json, mode 0600). list: id, label, libraries, created, last used (a day), expiry, status; never the key.
        revoke: the key stops working at once, also in a running server.
Exit codes: 0 ok · 1 error · 2 usage · 3 refused (an unknown library, a non-local address with no key).`;

/** What `serve` does about the address it is asked to listen on. A pure function of the address and the number of keys that can open something, so the rule is testable without listening on anything. */
export type HostPolicy = { action: 'ok' } | { action: 'warn' } | { action: 'refuse'; message: string };
export function hostPolicy(host: string, activeKeys: number): HostPolicy {
  if (isLoopbackHost(host)) return { action: 'ok' };
  if (activeKeys === 0) return { action: 'refuse', message: `Refusing to listen on ${host} with no key: nothing could be read, and the address is reachable from other machines. Make one first: nexus-librarian key add <library...>` };
  return { action: 'warn' };
}
/** The warning printed when the server listens on an address other machines can reach. */
export const exposureWarning = (hostPort: string): string => `WARNING: listening on ${hostPort} exposes the passages of every library a key can read to every machine that can reach this address, over plain HTTP: keys and passages cross the network unencrypted, and anyone who can reach the port can try keys. Put a reverse proxy with TLS in front of it, or use --host 127.0.0.1.`;
/** The mode of the key file when other users can read it (group or others), else null (also when there is no file). */
export function looseKeyFileMode(file: string): number | null { try { const m = fs.statSync(file).mode & 0o777; return m & 0o077 ? m : null; } catch { return null; } }
const modeText = (m: number): string => '0' + m.toString(8);
const looseWarning = (file: string, m: number): string => `WARNING: the key file ${file} can be read by other users (mode ${modeText(m)}). Run: chmod 600 ${file}`;

const fail = (code: number, msg: string): number => { console.error(`nexus-librarian: ${msg}`); return code; };

/** Runs `serve` or `key`. Resolves with an exit code; `serve` resolves only when the server has been stopped by a signal. */
export async function runHttpCommand(args: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const cmd = args[0]; const rest = args.slice(1);
  const has = (n: string): boolean => rest.includes(n);
  const values = (n: string): string[] => rest.flatMap((a, i) => (a === n && rest[i + 1] !== undefined ? [rest[i + 1]!] : []));
  const one = (n: string): string | undefined => values(n).at(-1);
  const VALUE = ['--port', '--host', '--cors-origin', '--rate', '--rate-address', '--timeout', '--max-connections', '--allowed-host', '--label', '--expires'];
  const positional = rest.filter((a, i) => !a.startsWith('-') && !VALUE.includes(rest[i - 1] ?? ''));
  const keysFile = keysFilePath(env);
  const int = (n: string, min: number, max: number): number | undefined | 'bad' => { const v = one(n); if (v === undefined) return undefined; return /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max ? Number(v) : 'bad'; };

  if (has('--help') || has('-h') || (cmd === 'key' && !positional.length && !rest.length)) { console.log(SERVE_HELP); return 0; }

  if (cmd === 'key') {
    const sub = positional[0]; const json = has('--json'); const loose = looseKeyFileMode(keysFile);
    // a key file that other users can read is said out loud; `key add` and `key revoke` write the file again with mode 0600, which fixes it
    const afterKey = (): void => { const now = looseKeyFileMode(keysFile); if (now !== null) console.error(looseWarning(keysFile, now)); else if (loose !== null) console.error(`The key file ${keysFile} could be read by other users (mode ${modeText(loose)}); it is now mode 0600.`); };
    try {
      if (sub === 'add') {
        const libs = positional.slice(1); if (!libs.length) return fail(2, 'key add needs at least one library id: nexus-librarian key add <library...> [--label TEXT] [--expires DAYS]');
        const known = loadConfig(env).corpora.map((c) => c.id); const unknown = libs.filter((l) => !known.includes(l));
        if (unknown.length) return fail(3, `No library ${unknown.map((u) => `"${u}"`).join(', ')}. Known: ${known.length ? known.join(', ') : '(none: add a folder first with nexus-librarian add <folder>)'}.`);
        const days = int('--expires', 1, 3650); if (days === 'bad') return fail(2, '--expires needs a whole number of days (1 to 3650).');
        const made = addKey(keysFile, { libraries: libs, ...(one('--label') !== undefined ? { label: one('--label')! } : {}), ...(days !== undefined ? { expiresDays: days } : {}) });
        if (json) console.log(JSON.stringify({ key: made.key, ...made.record }, null, 2));
        else console.log(`API key (shown once; only a salted hash is kept):\n\n  ${made.key}\n\nid ${made.record.id}   libraries: ${made.record.libraries.join(', ')}${made.record.label ? `   label: ${made.record.label}` : ''}   expires: ${made.record.expires ?? 'never'}\nSend it as:  Authorization: Bearer <key>.  Revoke it with:  nexus-librarian key revoke ${made.record.id}`);
        afterKey(); return 0;
      }
      if (sub === 'list') {
        const rows = listKeys(keysFile);
        if (json) console.log(JSON.stringify(rows, null, 2));
        else if (!rows.length) console.log('No keys yet. Make one: nexus-librarian key add <library...>');
        else for (const r of rows) console.log(`${r.id}  ${r.status.padEnd(7)}  libraries: ${r.libraries.join(', ')}  label: ${r.label || '-'}  created ${r.created.slice(0, 10)}  last used ${r.lastUsed ?? 'never'}  expires ${r.expires ? r.expires.slice(0, 10) : 'never'}${r.revoked ? `  revoked ${r.revoked.slice(0, 10)}` : ''}`);
        afterKey(); return 0;
      }
      if (sub === 'revoke') {
        const id = positional[1]; if (!id) return fail(2, 'key revoke needs the id that `key list` shows.');
        if (!revokeKey(keysFile, id)) { afterKey(); return fail(3, `No key "${id}". See: nexus-librarian key list`); }
        console.log(`Key ${id} is revoked.`); afterKey(); return 0;
      }
    } catch (e) { return fail(1, (e as Error).message); }
    return fail(2, 'usage: nexus-librarian key add <library...> [--label TEXT] [--expires DAYS] | key list | key revoke <id>   (nexus-librarian key --help)');
  }

  // serve
  const port = int('--port', 0, 65535) ?? (env.LIBRARIAN_PORT !== undefined && env.LIBRARIAN_PORT !== '' ? (/^\d+$/.test(env.LIBRARIAN_PORT) && Number(env.LIBRARIAN_PORT) <= 65535 ? Number(env.LIBRARIAN_PORT) : 'bad') : DEFAULT_PORT);
  if (port === 'bad') return fail(2, '--port (or $LIBRARIAN_PORT) must be a port number, 0 to 65535.');
  const rate = int('--rate', 1, 100000); const rateAddr = int('--rate-address', 1, 100000); const timeout = int('--timeout', 1, 600); const maxConn = int('--max-connections', 1, 100000);
  if (rate === 'bad' || rateAddr === 'bad' || timeout === 'bad' || maxConn === 'bad') return fail(2, '--rate and --rate-address need a whole number of requests a minute; --timeout a whole number of seconds (1 to 600); --max-connections a whole number (1 to 100000).');
  const host = one('--host') ?? '127.0.0.1';
  let origins: string[]; try { origins = values('--cors-origin').flatMap((v) => v.split(',')).filter((v) => v.trim()).map(parseCorsOrigin); } catch (e) { return fail(2, (e as Error).message); }
  let allowedHosts: string[]; try { allowedHosts = values('--allowed-host').flatMap((v) => v.split(',')).filter((v) => v.trim()).map(parseAllowedHost); } catch (e) { return fail(2, (e as Error).message); }
  const active = new KeyStore(keysFile).activeCount(); const policy = hostPolicy(host, active);
  if (policy.action === 'refuse') return fail(3, policy.message);
  const looseNow = looseKeyFileMode(keysFile); if (looseNow !== null) console.error(looseWarning(keysFile, looseNow));
  if (has('--dry-run')) {   // nothing is bound: the options, the key file and the address rule are checked, and what would happen is printed
    if (policy.action === 'warn') console.error(exposureWarning(`${host}:${port}`));
    console.log(`nexus-librarian would serve http://${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${port}  (${active} active key${active === 1 ? '' : 's'}; dry run: nothing is listening)`); return 0;
  }
  const s = createHttpServer({ host, port, env, keysFile, corsOrigins: origins, allowedHosts, ...(has('--log-queries') ? { logQueries: true } : {}), limits: { ...(rate !== undefined ? { ratePerKey: rate } : {}), ...(rateAddr !== undefined ? { ratePerAddress: rateAddr } : {}), ...(timeout !== undefined ? { requestTimeoutMs: timeout * 1000 } : {}), ...(maxConn !== undefined ? { maxConnections: maxConn } : {}) } });
  // stop on SIGINT / SIGTERM: the handlers exist before the address is printed, so a signal that follows the first line is never missed
  let stop: (code: number) => void = () => undefined; const stopped = new Promise<number>((resolve) => { stop = resolve; }); let stopping = false;
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { if (stopping) return; stopping = true; void s.close().then(() => closeLocalEmbedders()).catch(() => undefined).then(() => stop(0)); });
  let where: { host: string; port: number };
  try { where = await s.listen(); } catch (e) { return fail(1, `cannot listen on ${host}:${port}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`); }
  if (policy.action === 'warn') console.error(exposureWarning(`${where.host}:${where.port}`));
  console.log(`nexus-librarian serving http://${where.host.includes(':') ? `[${where.host}]` : where.host}:${where.port}  (${active} active key${active === 1 ? '' : 's'}${active === 0 ? ': make one with nexus-librarian key add <library...>' : ''}; page at /, health at /health; Ctrl+C to stop)`);
  return stopped;
}
